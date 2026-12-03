import type { Type, TypeField } from "@deterministic-code/deterministic-generators-common/parser";

type ServiceMethod = { name: string; input: string; output: string };

export type CmpName = "eq" | "ne" | "gt" | "lt" | "ge" | "le";

export type CrudAtom = { field: string; type: string; op: CmpName };

export type CrudOrder = { field: string; direction: "asc" | "desc" };

export type CrudAggregate = {
  fn: "count" | "sum" | "min" | "max";
  field?: string;
};

export type CrudMethod = {
  name: string;
  verb: "get" | "update" | "delete";
  single: boolean;
  projection?: string;
  aggregate?: CrudAggregate;
  groupBy: string[];
  predicate: CrudAtom[];
  orderBy: CrudOrder[];
  setFields?: string[];
  itemKeyed: boolean;
};

export type CrudParam = { field: string; type: string };

export type SelectField =
  | { kind: "column"; field: string }
  | { kind: "aggregate"; fn: NonNullable<CrudAggregate["fn"]>; field: string };

export type CrudConvention =
  | { kind: "get_by"; field: string }
  | { kind: "update_by" }
  | { kind: "delete_by" };

const OPS: readonly [string, CmpName][] = [
  ["greater_than_or_equal_", "ge"],
  ["less_than_or_equal_", "le"],
  ["greater_than_", "gt"],
  ["less_than_", "lt"],
  ["not_equal_", "ne"],
];

const injectedId = (name: string): TypeField => ({
  name,
  type: "integer",
  kind: "primitive",
  base: "integer",
  isArray: false,
  isNullable: false,
  isId: true,
});

const idsOf = (bound: Type): string[] => {
  if (bound.ids !== undefined && bound.ids.length > 0) return [...bound.ids];
  const marked = bound.fields.filter((field) => field.isId === true).map((field) => field.name);
  if (marked.length > 0) return marked;
  if (bound.inherits === "set") return ["id"];
  return [];
};

const isCollection = (field: TypeField): boolean =>
  field.kind === "type" && (field.isArray || field.isMap === true);

export const fieldOf = (bound: Type, name: string): TypeField => {
  const found = bound.fields.find((field) => field.name === name);
  if (found !== undefined) return found;
  if (idsOf(bound).includes(name)) return injectedId(name);
  throw new Error(`field '${name}' missing on ${bound.name}`);
};

export const persistedFields = (bound: Type): TypeField[] => {
  const columns = bound.fields.filter((field) => !isCollection(field));
  const names = new Set(columns.map((field) => field.name));
  const extra = idsOf(bound)
    .filter((name) => !names.has(name))
    .map((name) => fieldOf(bound, name));
  return [...extra, ...columns];
};

export const writableFields = (bound: Type): TypeField[] => {
  const ids = new Set(idsOf(bound));
  return persistedFields(bound).filter((field) => !ids.has(field.name));
};

const takeOrder = (name: string): { rest: string; orderBy: CrudOrder[] } => {
  const orderBy: CrudOrder[] = [];
  let rest = name;
  while (true) {
    const index = rest.lastIndexOf("_order_by_");
    if (index === -1) break;
    const tail = rest.slice(index + "_order_by_".length);
    const matched = /^(.*)_((?:asc|desc))$/.exec(tail);
    if (matched === null) throw new Error(`unknown order direction: ${tail}`);
    orderBy.unshift({ field: matched[1]!, direction: matched[2] as "asc" | "desc" });
    rest = rest.slice(0, index);
  }
  return { rest, orderBy };
};

const parseAtom = (atom: string, bound: Type): CrudAtom[] => {
  if (atom === "id") {
    return idsOf(bound).map((name) => {
      const field = fieldOf(bound, name);
      return { field: name, type: field.type, op: "eq" as const };
    });
  }
  for (const [prefix, op] of OPS) {
    if (!atom.startsWith(prefix)) continue;
    const name = atom.slice(prefix.length);
    const field = fieldOf(bound, name);
    return [{ field: name, type: field.type, op }];
  }
  const field = fieldOf(bound, atom);
  return [{ field: atom, type: field.type, op: "eq" }];
};

const parsePredicate = (text: string, bound: Type): CrudAtom[] => {
  if (text.length === 0) return [];
  return text.split("_and_").flatMap((atom) => parseAtom(atom, bound));
};

const matchSetFields = (text: string, bound: Type): string[] => {
  const names = persistedFields(bound)
    .map((field) => field.name)
    .sort((a, b) => b.length - a.length);
  const found: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    const hit = names.find((name) => rest === name || rest.startsWith(`${name}_`));
    if (hit === undefined) throw new Error(`unknown set field in '${text}' on ${bound.name}`);
    found.push(hit);
    rest = rest.slice(hit.length);
    if (rest.startsWith("_")) rest = rest.slice(1);
  }
  if (found.length === 0) throw new Error(`unknown set field in '${text}' on ${bound.name}`);
  return found;
};

const parseAggTail = (
  segments: string[],
  bound: Type,
): { predicate: CrudAtom[]; groupBy: string[] } => {
  const predicate: CrudAtom[] = [];
  const groupBy: string[] = [];
  for (const segment of segments) {
    const hasOp = OPS.some(([prefix]) => segment.startsWith(prefix));
    if (hasOp || segment === "id") {
      predicate.push(...parsePredicate(segment, bound));
      continue;
    }
    fieldOf(bound, segment);
    groupBy.push(segment);
  }
  return { predicate, groupBy };
};

const parseAggregate = (
  fn: CrudAggregate["fn"],
  tail: string,
  bound: Type,
): Pick<CrudMethod, "aggregate" | "predicate" | "groupBy"> => {
  const segments = tail.length === 0 ? [] : tail.split("_by_");
  if (fn === "count") {
    return { aggregate: { fn }, ...parseAggTail(segments, bound) };
  }
  const measure = segments[0];
  if (measure === undefined || measure.length === 0) {
    throw new Error(`get_${fn} needs a measure field`);
  }
  fieldOf(bound, measure);
  return { aggregate: { fn, field: measure }, ...parseAggTail(segments.slice(1), bound) };
};

const requireOutput = (method: ServiceMethod, expected: string): void => {
  if (method.output !== expected) {
    throw new Error(`${method.name}: expected output ${expected}`);
  }
};

const requireInput = (
  method: ServiceMethod,
  params: CrudParam[],
  bound: Type,
  itemKeyed: boolean,
): void => {
  if (itemKeyed) {
    if (method.input !== bound.name) {
      throw new Error(`${method.name}: expected input ${bound.name}`);
    }
    return;
  }
  if (params.length === 1 && method.input !== params[0]!.type) {
    throw new Error(`${method.name}: expected input ${params[0]!.type}`);
  }
};

const outputOf = (parsed: CrudMethod, bound: Type): string => {
  if (parsed.verb !== "get") return bound.name;
  if (parsed.aggregate !== undefined) {
    if (parsed.groupBy.length > 0) return `${bound.name}[]`;
    if (parsed.aggregate.fn === "count") return "integer";
    return fieldOf(bound, parsed.aggregate.field!).type;
  }
  if (parsed.projection !== undefined) {
    const type = fieldOf(bound, parsed.projection).type;
    return parsed.single ? type : `${type}[]`;
  }
  return parsed.single ? bound.name : `${bound.name}[]`;
};

export const setFieldsOf = (parsed: CrudMethod, bound: Type): TypeField[] => {
  const keyed = new Set(parsed.predicate.map((atom) => atom.field));
  if (parsed.setFields !== undefined) {
    return parsed.setFields.map((name) => fieldOf(bound, name));
  }
  return writableFields(bound).filter((field) => !keyed.has(field.name));
};

export const paramsOf = (parsed: CrudMethod, bound: Type): CrudParam[] => {
  if (parsed.itemKeyed) return [];
  if (parsed.verb === "update") {
    return [
      ...setFieldsOf(parsed, bound).map((field) => ({
        field: field.name,
        type: field.type,
      })),
      ...parsed.predicate.map((atom) => ({ field: atom.field, type: atom.type })),
    ];
  }
  return parsed.predicate.map((atom) => ({ field: atom.field, type: atom.type }));
};

export const selectFieldsOf = (parsed: CrudMethod, bound: Type): SelectField[] => {
  if (parsed.aggregate !== undefined) {
    const fields: SelectField[] = parsed.groupBy.map((field) => ({
      kind: "column" as const,
      field,
    }));
    fields.push({
      kind: "aggregate",
      fn: parsed.aggregate.fn,
      field: parsed.aggregate.fn === "count" ? "*" : parsed.aggregate.field!,
    });
    return fields;
  }
  if (parsed.projection !== undefined) {
    return [{ kind: "column", field: parsed.projection }];
  }
  return persistedFields(bound).map((field) => ({ kind: "column" as const, field: field.name }));
};

export const storedProceduresEnabled = (settings: Record<string, string>): boolean =>
  String(settings["datasource.use_stored_procedures"]) === "true";

export const crudRoutineName = (service: string, method: string): string =>
  `${service}_${method}`;

const emptyMethod = (name: string, verb: CrudMethod["verb"]): CrudMethod => ({
  name,
  verb,
  single: false,
  groupBy: [],
  predicate: [],
  orderBy: [],
  itemKeyed: false,
});

export const crudMethod = (method: ServiceMethod, bound: Type): CrudMethod => {
  const name = method.name;
  let parsed: CrudMethod;
  if (name === "update_by" || name.startsWith("update_")) {
    parsed = parseUpdate(name, bound);
  } else if (name === "delete_by" || name.startsWith("delete_by")) {
    parsed = parseDelete(name, bound);
  } else if (name.startsWith("get_")) {
    parsed = parseGet(name, bound);
  } else {
    throw new Error(`unknown method convention: ${name}`);
  }
  for (const order of parsed.orderBy) fieldOf(bound, order.field);
  requireInput(method, paramsOf(parsed, bound), bound, parsed.itemKeyed);
  requireOutput(method, outputOf(parsed, bound));
  return parsed;
};

export const crudConvention = (
  method: ServiceMethod,
  bound: Type,
): CrudConvention => {
  const parsed = crudMethod(method, bound);
  if (
    parsed.verb === "get" &&
    parsed.predicate.length === 1 &&
    parsed.predicate[0]!.op === "eq" &&
    !parsed.single &&
    parsed.projection === undefined &&
    parsed.aggregate === undefined &&
    parsed.orderBy.length === 0
  ) {
    return { kind: "get_by", field: parsed.predicate[0]!.field };
  }
  if (parsed.verb === "update" && parsed.itemKeyed) return { kind: "update_by" };
  if (parsed.verb === "delete" && parsed.itemKeyed) return { kind: "delete_by" };
  throw new Error(`unknown method convention: ${method.name}`);
};

const parseUpdate = (name: string, bound: Type): CrudMethod => {
  const set = /^update_set_(.+)_by_(.+)$/.exec(name);
  if (set !== null) {
    const { rest, orderBy } = takeOrder(set[2]!);
    if (orderBy.length > 0) throw new Error(`${name}: update cannot order`);
    return {
      ...emptyMethod(name, "update"),
      setFields: matchSetFields(set[1]!, bound),
      predicate: parsePredicate(rest, bound),
    };
  }
  const by = /^update_by(?:_(.+))?$/.exec(name);
  if (by === null) throw new Error(`unknown method convention: ${name}`);
  if (by[1] === undefined) return { ...emptyMethod(name, "update"), itemKeyed: true };
  const { rest, orderBy } = takeOrder(by[1]);
  if (orderBy.length > 0) throw new Error(`${name}: update cannot order`);
  return { ...emptyMethod(name, "update"), predicate: parsePredicate(rest, bound) };
};

const parseDelete = (name: string, bound: Type): CrudMethod => {
  const by = /^delete_by(?:_(.+))?$/.exec(name);
  if (by === null) throw new Error(`unknown method convention: ${name}`);
  if (by[1] === undefined) return { ...emptyMethod(name, "delete"), itemKeyed: true };
  const { rest, orderBy } = takeOrder(by[1]);
  if (orderBy.length > 0) throw new Error(`${name}: delete cannot order`);
  return { ...emptyMethod(name, "delete"), predicate: parsePredicate(rest, bound) };
};

const parseGet = (name: string, bound: Type): CrudMethod => {
  const single = name.startsWith("get_single_");
  const rest = single ? name.slice("get_single_".length) : name.slice("get_".length);
  const ordered = takeOrder(rest);
  const agg = /^(count|sum|min|max)(?:_by_(.*))?$/.exec(ordered.rest);
  if (agg !== null) {
    const fn = agg[1] as CrudAggregate["fn"];
    const parsed = parseAggregate(fn, agg[2] ?? "", bound);
    return {
      ...emptyMethod(name, "get"),
      single: single || parsed.groupBy.length === 0,
      orderBy: ordered.orderBy,
      ...parsed,
    };
  }
  const proj = /^(?:(.*?)_)?by_(.+)$/.exec(ordered.rest);
  if (proj === null) throw new Error(`unknown method convention: ${name}`);
  const projection = proj[1] === undefined || proj[1].length === 0 ? undefined : proj[1];
  if (projection !== undefined) fieldOf(bound, projection);
  return {
    ...emptyMethod(name, "get"),
    single,
    projection,
    predicate: parsePredicate(proj[2]!, bound),
    orderBy: ordered.orderBy,
  };
};
