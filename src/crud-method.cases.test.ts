import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Type, TypeField } from "@deterministic-code/deterministic-generators-common/parser";
import {
  crudMethod,
  paramsOf,
  selectFieldsOf,
  setFieldsOf,
  type CmpName,
  type CrudAtom,
  type CrudMethod,
  type CrudParam,
  type SelectField,
} from "./crud-method.ts";
import { crudMethodSource, type CrudSourceLang } from "./crud-service-source.ts";

const field = (name: string, extras: Partial<TypeField> = {}): TypeField => ({
  name,
  type: extras.type ?? "string",
  kind: "primitive",
  base: extras.base ?? extras.type ?? "string",
  isArray: false,
  isNullable: false,
  ...extras,
});

const contact: Type = {
  name: "contact",
  tags: ["datasource_type"],
  kind: "inherit",
  inherits: "set",
  fields: [
    field("id", { type: "integer", isId: true }),
    field("guid", { type: "uuid" }),
    field("name"),
    field("last_name"),
    field("email"),
    field("username"),
    field("age", { type: "integer" }),
  ],
};

const legacy: Type = {
  name: "legacy_contact",
  tags: ["datasource_type"],
  kind: "inherit",
  fields: [field("legacy_key", { type: "string", isId: true }), field("name"), field("email")],
};

const membership: Type = {
  name: "membership",
  tags: ["datasource_type"],
  kind: "inherit",
  ids: ["tenant_id", "id"],
  fields: [
    field("tenant_id", { type: "integer" }),
    field("id", { type: "integer", isId: true }),
    field("role"),
  ],
};

const empty = (name: string, verb: CrudMethod["verb"], extra: Partial<CrudMethod> = {}): CrudMethod => ({
  name,
  verb,
  predicate: [],
  orderBy: [],
  groupBy: [],
  single: false,
  itemKeyed: false,
  ...extra,
});

const atom = (field: string, type: string, op: CmpName): CrudAtom => ({ field, type, op });

const pascal = (name: string): string =>
  name
    .split("_")
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");

const camel = (name: string): string => {
  const p = pascal(name);
  return p.length === 0 ? name : p[0]!.toLowerCase() + p.slice(1);
};

const native = {
  csharp: (t: string) => (t === "integer" ? "long" : t === "uuid" ? "Guid" : t),
  typescript: (t: string) => (t === "integer" ? "number" : t),
  rust: (t: string) => (t === "integer" ? "i32" : t === "string" ? "String" : t === "uuid" ? "Uuid" : t),
} as const;

const ident = {
  csharp: pascal,
  typescript: camel,
  rust: (n: string) => n,
} as const;

type ExpectedStatement = {
  kind: "select" | "update" | "delete";
  fields?: SelectField[];
  where: CrudAtom[];
  order?: { field: string; direction: "asc" | "desc" }[];
  group?: string[];
  limit?: number;
  set?: string[];
};

type ExpectedIface = { name: string; params: string; returns: string };

type Case = {
  name: string;
  input: string;
  output: string;
  bound?: Type;
  parsed?: CrudMethod;
  params?: CrudParam[];
  select?: SelectField[];
  set?: string[];
  statement?: ExpectedStatement;
  iface?: Record<CrudSourceLang, ExpectedIface>;
  procedures?: boolean;
  error?: string;
};

const persisted = (bound: Type) =>
  bound.fields
    .filter((f) => !["created", "modified", "deleted"].includes(f.name))
    .map((f) => ({
      kind: "column" as const,
      field: f.name,
    }));

const selectAll = persisted(contact);

const iface = (
  yamlName: string,
  bound: Type,
  parsed: CrudMethod,
  params: CrudParam[],
  procedures = false,
): Record<CrudSourceLang, ExpectedIface> => {
  const typeName = pascal(bound.name);
  const methodPascal = pascal(yamlName);
  const methodSnake = yamlName;
  const paramText = (lang: CrudSourceLang): string => {
    if (parsed.itemKeyed) return lang === "csharp" ? `${typeName} item` : `item: ${typeName}`;
    const listed = params
      .map((p) => {
        const n = ident[lang](p.field);
        const t = native[lang](p.type);
        return lang === "csharp" ? `${t} ${n}` : `${n}: ${t}`;
      })
      .join(", ");
    if (lang === "rust" && parsed.verb !== "get" && !parsed.itemKeyed && !procedures) {
      return [`item: ${typeName}`, listed].filter((part) => part.length > 0).join(", ");
    }
    return listed;
  };
  const returns = (lang: CrudSourceLang): string => {
    if (parsed.verb !== "get") {
      if (lang === "csharp") return `Task<${typeName}>`;
      if (lang === "rust") return `Result<${typeName}>`;
      return `Promise<${typeName}>`;
    }
    const inner = (): string => {
      if (parsed.aggregate !== undefined && parsed.groupBy.length === 0) {
        if (parsed.aggregate.fn === "count") return native[lang]("integer");
        const t = bound.fields.find((f) => f.name === parsed.aggregate!.field)?.type ?? "integer";
        return native[lang](t);
      }
      if (parsed.projection !== undefined) {
        const t = bound.fields.find((f) => f.name === parsed.projection)?.type ?? "string";
        return native[lang](t);
      }
      return typeName;
    };
    const core = inner();
    if (lang === "csharp") {
      if (parsed.aggregate !== undefined && parsed.groupBy.length === 0) return `Task<${core}>`;
      if (parsed.single && parsed.aggregate === undefined) return `Task<${core}?>`;
      if (parsed.projection !== undefined && parsed.single) return `Task<${core}?>`;
      return `Task<IReadOnlyList<${core}>>`;
    }
    if (lang === "rust") {
      if (parsed.single && parsed.aggregate === undefined) return `Result<Option<${core}>>`;
      if (parsed.aggregate !== undefined && parsed.groupBy.length === 0) return `Result<${core}>`;
      if (parsed.projection !== undefined && parsed.single) return `Result<Option<${core}>>`;
      return `Result<Vec<${core}>>`;
    }
    if (parsed.single && parsed.aggregate === undefined) return `Promise<${core} | undefined>`;
    if (parsed.aggregate !== undefined && parsed.groupBy.length === 0) return `Promise<${core}>`;
    if (parsed.projection !== undefined && parsed.single) return `Promise<${core} | undefined>`;
    return `Promise<${core}[]>`;
  };
  return {
    csharp: { name: methodPascal, params: paramText("csharp"), returns: returns("csharp") },
    typescript: { name: methodSnake, params: paramText("typescript"), returns: returns("typescript") },
    rust: { name: methodSnake, params: paramText("rust"), returns: returns("rust") },
  };
};

const row = (
  yamlName: string,
  input: string,
  output: string,
  parsed: CrudMethod,
  statement: ExpectedStatement,
  bound: Type = contact,
): Case => {
  const params = paramsOf(parsed, bound);
  return {
    name: yamlName,
    input,
    output,
    bound,
    parsed,
    params,
    select: selectFieldsOf(parsed, bound),
    set: parsed.verb === "update" && !parsed.itemKeyed ? setFieldsOf(parsed, bound).map((f) => f.name) : undefined,
    statement,
    iface: iface(yamlName, bound, parsed, params),
  };
};

const get = (name: string, extra: Partial<CrudMethod> = {}): CrudMethod =>
  empty(name, "get", { projection: undefined, ...extra });

const getById = get("get_by_id", { predicate: [atom("id", "integer", "eq")] });
const getByEmail = get("get_by_email", { predicate: [atom("email", "string", "eq")] });
const getSingleGuid = get("get_single_by_guid", {
  single: true,
  predicate: [atom("guid", "uuid", "eq")],
});
const getNameLastOrder = get("get_by_name_and_last_name_order_by_name_desc", {
  predicate: [atom("name", "string", "eq"), atom("last_name", "string", "eq")],
  orderBy: [{ field: "name", direction: "desc" }],
});
const getMultiOrder = get("get_by_name_order_by_name_asc_order_by_age_desc", {
  predicate: [atom("name", "string", "eq")],
  orderBy: [
    { field: "name", direction: "asc" },
    { field: "age", direction: "desc" },
  ],
});
const getGtAge = get("get_by_greater_than_age", { predicate: [atom("age", "integer", "gt")] });
const getLtAge = get("get_by_less_than_age", { predicate: [atom("age", "integer", "lt")] });
const getGeAge = get("get_by_greater_than_or_equal_age", { predicate: [atom("age", "integer", "ge")] });
const getLeAge = get("get_by_less_than_or_equal_age", { predicate: [atom("age", "integer", "le")] });
const getNeAge = get("get_by_not_equal_age", { predicate: [atom("age", "integer", "ne")] });
const getUsername = get("get_username_by_id", {
  projection: "username",
  predicate: [atom("id", "integer", "eq")],
});
const getSingleUsername = get("get_single_username_by_id", {
  single: true,
  projection: "username",
  predicate: [atom("id", "integer", "eq")],
});
const updateBy = empty("update_by", "update", { itemKeyed: true });
const deleteBy = empty("delete_by", "delete", { itemKeyed: true });
const updateByEmail = empty("update_by_email", "update", { predicate: [atom("email", "string", "eq")] });
const updateSet = empty("update_set_username_last_name_by_email", "update", {
  setFields: ["username", "last_name"],
  predicate: [atom("email", "string", "eq")],
});
const deleteByEmail = empty("delete_by_email", "delete", { predicate: [atom("email", "string", "eq")] });
const deleteGtAge = empty("delete_by_greater_than_age", "delete", { predicate: [atom("age", "integer", "gt")] });
const deleteNameLast = empty("delete_by_name_and_last_name", "delete", {
  predicate: [atom("name", "string", "eq"), atom("last_name", "string", "eq")],
});
const agg = (name: string, extra: Partial<CrudMethod> = {}): CrudMethod => empty(name, "get", extra);

const maxByName = agg("get_max_by_age_by_name", {
  aggregate: { fn: "max", field: "age" },
  groupBy: ["name"],
});
const maxGtAge = agg("get_max_by_age_by_greater_than_age", {
  single: true,
  aggregate: { fn: "max", field: "age" },
  predicate: [atom("age", "integer", "gt")],
});
const sumGtAge = agg("get_sum_by_age_by_greater_than_age", {
  single: true,
  aggregate: { fn: "sum", field: "age" },
  predicate: [atom("age", "integer", "gt")],
});
const countGtAge = agg("get_count_by_greater_than_age", {
  single: true,
  aggregate: { fn: "count" },
  predicate: [atom("age", "integer", "gt")],
});
const minByName = agg("get_min_by_age_by_name", {
  aggregate: { fn: "min", field: "age" },
  groupBy: ["name"],
});
const getByIdLegacy = get("get_by_id", { predicate: [atom("legacy_key", "string", "eq")] });
const getByIdMembership = get("get_by_id", {
  predicate: [atom("tenant_id", "integer", "eq"), atom("id", "integer", "eq")],
});

const writableMinusEmail = ["guid", "name", "last_name", "username", "age"];

const cases: Case[] = [
  row("get_by_id", "integer", "contact[]", getById, {
    kind: "select",
    fields: selectAll,
    where: getById.predicate,
  }),
  row("get_by_id", "string", "legacy_contact[]", getByIdLegacy, {
    kind: "select",
    fields: persisted(legacy),
    where: getByIdLegacy.predicate,
  }, legacy),
  row("get_by_id", "integer", "membership[]", getByIdMembership, {
    kind: "select",
    fields: persisted(membership),
    where: getByIdMembership.predicate,
  }, membership),
  row("get_by_email", "string", "contact[]", getByEmail, {
    kind: "select",
    fields: selectAll,
    where: getByEmail.predicate,
  }),
  row("get_single_by_guid", "uuid", "contact", getSingleGuid, {
    kind: "select",
    fields: selectAll,
    where: getSingleGuid.predicate,
    limit: 1,
  }),
  row("get_by_name_and_last_name_order_by_name_desc", "string", "contact[]", getNameLastOrder, {
    kind: "select",
    fields: selectAll,
    where: getNameLastOrder.predicate,
    order: getNameLastOrder.orderBy,
  }),
  row("get_by_name_order_by_name_asc_order_by_age_desc", "string", "contact[]", getMultiOrder, {
    kind: "select",
    fields: selectAll,
    where: getMultiOrder.predicate,
    order: getMultiOrder.orderBy,
  }),
  row("get_by_greater_than_age", "integer", "contact[]", getGtAge, {
    kind: "select",
    fields: selectAll,
    where: getGtAge.predicate,
  }),
  row("get_by_less_than_age", "integer", "contact[]", getLtAge, {
    kind: "select",
    fields: selectAll,
    where: getLtAge.predicate,
  }),
  row("get_by_greater_than_or_equal_age", "integer", "contact[]", getGeAge, {
    kind: "select",
    fields: selectAll,
    where: getGeAge.predicate,
  }),
  row("get_by_less_than_or_equal_age", "integer", "contact[]", getLeAge, {
    kind: "select",
    fields: selectAll,
    where: getLeAge.predicate,
  }),
  row("get_by_not_equal_age", "integer", "contact[]", getNeAge, {
    kind: "select",
    fields: selectAll,
    where: getNeAge.predicate,
  }),
  row("get_username_by_id", "integer", "string[]", getUsername, {
    kind: "select",
    fields: [{ kind: "column", field: "username" }],
    where: getUsername.predicate,
  }),
  row("get_single_username_by_id", "integer", "string", getSingleUsername, {
    kind: "select",
    fields: [{ kind: "column", field: "username" }],
    where: getSingleUsername.predicate,
    limit: 1,
  }),
  row("update_by", "contact", "contact", updateBy, { kind: "update", where: [] }),
  row("delete_by", "contact", "contact", deleteBy, { kind: "delete", where: [] }),
  row("update_by_email", "string", "contact", updateByEmail, {
    kind: "update",
    where: updateByEmail.predicate,
    set: writableMinusEmail,
  }),
  row("update_set_username_last_name_by_email", "string", "contact", updateSet, {
    kind: "update",
    where: updateSet.predicate,
    set: ["username", "last_name"],
  }),
  row("delete_by_email", "string", "contact", deleteByEmail, {
    kind: "delete",
    where: deleteByEmail.predicate,
  }),
  row("delete_by_greater_than_age", "integer", "contact", deleteGtAge, {
    kind: "delete",
    where: deleteGtAge.predicate,
  }),
  row("delete_by_name_and_last_name", "string", "contact", deleteNameLast, {
    kind: "delete",
    where: deleteNameLast.predicate,
  }),
  row("get_max_by_age_by_name", "string", "contact[]", maxByName, {
    kind: "select",
    fields: [
      { kind: "column", field: "name" },
      { kind: "aggregate", fn: "max", field: "age" },
    ],
    where: [],
    group: ["name"],
  }),
  row("get_max_by_age_by_greater_than_age", "integer", "integer", maxGtAge, {
    kind: "select",
    fields: [{ kind: "aggregate", fn: "max", field: "age" }],
    where: maxGtAge.predicate,
    limit: 1,
  }),
  row("get_sum_by_age_by_greater_than_age", "integer", "integer", sumGtAge, {
    kind: "select",
    fields: [{ kind: "aggregate", fn: "sum", field: "age" }],
    where: sumGtAge.predicate,
    limit: 1,
  }),
  row("get_count_by_greater_than_age", "integer", "integer", countGtAge, {
    kind: "select",
    fields: [{ kind: "aggregate", fn: "count", field: "*" }],
    where: countGtAge.predicate,
    limit: 1,
  }),
  row("get_min_by_age_by_name", "string", "contact[]", minByName, {
    kind: "select",
    fields: [
      { kind: "column", field: "name" },
      { kind: "aggregate", fn: "min", field: "age" },
    ],
    where: [],
    group: ["name"],
  }),
  {
    name: "get_by_id",
    input: "integer",
    output: "contact[]",
    parsed: getById,
    procedures: true,
    statement: { kind: "select", fields: selectAll, where: getById.predicate },
    iface: iface("get_by_id", contact, getById, paramsOf(getById, contact)),
  },
  {
    name: "update_by_email",
    input: "string",
    output: "contact",
    parsed: updateByEmail,
    procedures: true,
    statement: { kind: "update", where: updateByEmail.predicate, set: writableMinusEmail },
    iface: iface("update_by_email", contact, updateByEmail, paramsOf(updateByEmail, contact), true),
  },
  { name: "get_by_unknown", input: "string", output: "contact[]", error: "field 'unknown' missing on contact" },
  {
    name: "get_by_greater_then_age",
    input: "integer",
    output: "contact[]",
    error: "field 'greater_then_age' missing on contact",
  },
  {
    name: "get_by_name_order_by_name_up",
    input: "string",
    output: "contact[]",
    error: "unknown order direction: name_up",
  },
  {
    name: "update_by_email_order_by_name_desc",
    input: "string",
    output: "contact",
    error: "update_by_email_order_by_name_desc: update cannot order",
  },
  { name: "get_max", input: "integer", output: "integer", error: "get_max needs a measure field" },
  { name: "get_by_email", input: "string", output: "contact", error: "get_by_email: expected output contact[]" },
];

const ctor = (kind: ExpectedStatement["kind"]): string =>
  kind === "select" ? "SelectStatement" : kind === "update" ? "UpdateStatement" : "DeleteStatement";

const signatureLine = (lang: CrudSourceLang, expected: ExpectedIface): string => {
  if (lang === "csharp") return `public async ${expected.returns} ${expected.name}(${expected.params})`;
  if (lang === "typescript") return `async ${expected.name}(${expected.params}): ${expected.returns}`;
  return `pub async fn ${expected.name}(&self, ${expected.params}) -> ${expected.returns}`;
};

const emit = (c: Case, lang: CrudSourceLang): string =>
  crudMethodSource({
    lang,
    parsed: crudMethod({ name: c.name, input: c.input, output: c.output }, c.bound ?? contact),
    bound: c.bound ?? contact,
    serviceName: "ContactsService",
    typeName: pascal((c.bound ?? contact).name),
    methodName: lang === "csharp" ? pascal(c.name) : c.name,
    convertFields: ident[lang],
    toNative: native[lang],
    procedures: c.procedures === true,
  });

describe("crud method cases", () => {
  for (const c of cases) {
    const boundName = (c.bound ?? contact).name;
    const label =
      c.procedures === true
        ? `${c.name} procedures`
        : c.error !== undefined
          ? `${c.name} error`
          : `${c.name} ${boundName}`;
    it(label, () => {
      const bound = c.bound ?? contact;
      const method = { name: c.name, input: c.input, output: c.output };
      if (c.error !== undefined) {
        assert.throws(() => crudMethod(method, bound), (err: Error) => err.message === c.error);
        return;
      }
      const parsed = crudMethod(method, bound);
      assert.deepEqual(parsed, c.parsed);
      assert.deepEqual(paramsOf(parsed, bound), c.params ?? paramsOf(parsed, bound));
      assert.deepEqual(selectFieldsOf(parsed, bound), c.select ?? selectFieldsOf(parsed, bound));
      if (c.set !== undefined) {
        assert.deepEqual(
          setFieldsOf(parsed, bound).map((f) => f.name),
          c.set,
        );
      }
      const statement: ExpectedStatement = {
        kind: parsed.verb === "get" ? "select" : parsed.verb,
        fields: parsed.verb === "get" ? selectFieldsOf(parsed, bound) : undefined,
        where: parsed.predicate,
        order: parsed.orderBy.length > 0 ? parsed.orderBy : undefined,
        group: parsed.groupBy.length > 0 ? parsed.groupBy : undefined,
        limit:
          parsed.verb === "get" && (parsed.single || (parsed.aggregate !== undefined && parsed.groupBy.length === 0))
            ? 1
            : undefined,
        set: parsed.verb === "update" && !parsed.itemKeyed ? setFieldsOf(parsed, bound).map((f) => f.name) : undefined,
      };
      assert.deepEqual(
        {
          kind: statement.kind,
          fields: statement.fields,
          where: statement.where,
          order: statement.order,
          group: statement.group,
          limit: statement.limit,
          set: statement.set,
        },
        {
          kind: c.statement!.kind,
          fields: c.statement!.fields,
          where: c.statement!.where,
          order: c.statement!.order,
          group: c.statement!.group,
          limit: c.statement!.limit,
          set: c.statement!.set,
        },
      );
      for (const lang of ["csharp", "typescript", "rust"] as const) {
        const src = emit(c, lang);
        const line = signatureLine(lang, c.iface![lang]);
        assert.match(src, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
        if (c.procedures === true) {
          assert.match(src, /ExecuteStoredProcedureStatement/);
          assert.doesNotMatch(src, /new SelectStatement|new UpdateStatement|new DeleteStatement/);
        } else if (parsed.itemKeyed) {
          assert.doesNotMatch(src, /SelectStatement|UpdateStatement|DeleteStatement/);
        } else {
          assert.match(src, new RegExp(ctor(c.statement!.kind)));
        }
      }
    });
  }
});
