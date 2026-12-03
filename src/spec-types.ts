import type {
  DatasourceTable,
  IDeterministic,
  ServiceByField,
  Type,
  TypeField,
} from "@deterministic-code/deterministic-generators-common/parser";

type ServiceRef = { name: string; tags: string[]; types?: string[] };

export const TYPES_YAML = "types.yaml";
export const DATASOURCE_YAML = "datasource.yaml";
export const DATASOURCE_SEEDS_YAML = "datasource_seeds.yaml";
export const SERVICES_YAML = "services.yaml";
export const ROUTES_YAML = "routes.yaml";

export const typeHasTag = (type: Type, tag: string): boolean =>
  type.tags.includes(tag);

export const serviceHasTag = (service: { tags: readonly string[] }, tag: string): boolean =>
  service.tags.includes(tag);

export const CRUD_SERVICE_TAG = "crud_service";
export const CUSTOM_SERVICE_TAG = "custom_service";

const servicesOf = (spec: IDeterministic): ServiceRef[] => {
  const listed = (spec.services as { services?: ServiceRef[] }).services;
  return listed ?? [];
};

export const crudServicesOf = (spec: IDeterministic): ServiceRef[] =>
  servicesOf(spec).filter((s) => serviceHasTag(s, CRUD_SERVICE_TAG));

export const boundTypeName = (service: ServiceRef): string => {
  const name = service.types?.[0];
  if (name === undefined || (service.types?.length ?? 0) !== 1) {
    throw new Error(`service '${service.name}' needs exactly one bound type`);
  }
  return name;
};

export { crudMethodSource } from "./crud-service-source.ts";
export {
  crudConvention,
  crudMethod,
  crudRoutineName,
  fieldOf,
  paramsOf,
  persistedFields,
  selectFieldsOf,
  setFieldsOf,
  storedProceduresEnabled,
  writableFields,
  type CmpName,
  type CrudAtom,
  type CrudConvention,
  type CrudMethod,
  type CrudOrder,
  type CrudParam,
  type SelectField,
} from "./crud-method.ts";

export const typesWithTag = (types: readonly Type[], tag: string): Type[] =>
  types.filter((type) => typeHasTag(type, tag));

export const datasourceTypesOf = (spec: IDeterministic): Type[] =>
  typesWithTag(spec.expandedTypes, "datasource_type");

export const isDictionaryType = (type: Type | undefined): boolean =>
  type?.inherits === "dictionary";

export const viewTypesOf = (spec: IDeterministic): Type[] =>
  typesWithTag(spec.expandedTypes, "view_type");

export const authoredViewTypesOf = (spec: IDeterministic): Type[] =>
  typesWithTag(spec.types, "view_type");

export const isManyToMany = (type: Type): boolean =>
  typeHasTag(type, "many_to_many");

export const isReadonlyLookup = (type: Type): boolean =>
  typeHasTag(type, "readonly_lookup");

/** Nested eager collections (`address[]`, `settings{}`) are view relations, not persisted columns. */
export const isCollectionField = (field: TypeField): boolean =>
  field.kind === "type" && (field.isArray || field.isMap === true);

export const columnFields = (fields: readonly TypeField[]): TypeField[] =>
  fields.filter((field) => !isCollectionField(field));

export const tableKind = (type: Type): string => {
  if (isManyToMany(type)) return "many-to-many";
  if (isReadonlyLookup(type)) return "readonly-lookup";
  return "standard";
};

type TypeKey = Pick<Type, "inherits" | "fields" | "ids">;

const markedIds = (type: TypeKey): string[] =>
  type.fields.filter((f) => f.isId === true).map((f) => f.name);

/** Ordered identity columns: `ids`, else `is_id`, else `is_fixed_id`, else injected `id`. */
export const identityColumns = (
  type?: TypeKey,
  table?: DatasourceTable,
): string[] => {
  if (type?.ids !== undefined && type.ids.length > 0) return [...type.ids];
  const marked = type !== undefined ? markedIds(type) : [];
  if (marked.length > 0) return marked;
  const fixed = table?.fields.find((f) => f.isFixedId);
  if (fixed) return [fixed.name];
  if (type?.inherits === "set" || type === undefined) return ["id"];
  return [];
};

export const primaryKeyColumn = (
  table: DatasourceTable | undefined,
  type?: TypeKey,
): string => identityColumns(type, table)[0] ?? "id";

export const pkName = (type: TypeKey, table?: DatasourceTable): string =>
  primaryKeyColumn(table, type);

export const isPkField = (
  field: TypeField,
  type: TypeKey,
  table?: DatasourceTable,
): boolean => identityColumns(type, table).includes(field.name);

export const uniqueLookupFields = (
  type: TypeKey & Pick<Type, "name">,
  table?: DatasourceTable,
): ServiceByField[] => {
  const out: ServiceByField[] = [];
  const add = (name: string) => {
    if (out.some((e) => e.field === name)) return;
    const f = type.fields.find((x) => x.name === name);
    if (f !== undefined && isCollectionField(f)) return;
    if (f === undefined || f.type.length === 0) {
      throw new Error(`${type.name}.${name} has no type`);
    }
    out.push({
      field: name,
      type: f.type,
      ...(typeof f.size === "number" ? { size: f.size } : {}),
    });
  };
  for (const name of identityColumns(type, table)) add(name);
  for (const overlay of table?.fields ?? []) {
    if (overlay.isUnique) add(overlay.name);
  }
  for (const name of table?.uniqueIndexFields ?? []) add(name);
  return out;
};

export const tableByName = (
  spec: IDeterministic,
): Map<string, DatasourceTable> =>
  new Map(spec.datasource.map((table) => [table.name, table]));

const splitDot = (value: string): [string, string] | undefined => {
  const i = value.indexOf(".");
  return i === -1 ? undefined : [value.slice(0, i), value.slice(i + 1)];
};

const identityNamesOf = (
  type: Type | undefined,
  byName: Map<string, Type>,
  stack: Set<string> = new Set(),
): Set<string> => {
  if (!type) return new Set();
  if (stack.has(type.name)) return new Set();
  const local = identityColumns(type);
  if (local.length > 0) return new Set(local);
  if (type.inherits && type.inherits !== "dictionary") {
    stack.add(type.name);
    return identityNamesOf(byName.get(type.inherits), byName, stack);
  }
  return new Set();
};

export const isOwnerIdentityRef = (
  references: TypeField["references"],
  selfName: string,
  byName: Map<string, Type>,
): boolean => {
  if (references === undefined) return false;
  const parts = (Array.isArray(references) ? references : [references]).map(
    (ref) => {
      const split = splitDot(ref);
      return split ? { type: split[0], field: split[1] } : { type: "", field: ref };
    },
  );
  const owner = parts[0]!.type;
  if (!owner || owner === selfName) return false;
  const identity = identityNamesOf(byName.get(owner), byName);
  return parts.every((p) => p.type === owner && identity.has(p.field));
};

export const dictionaryEntryFields = (
  dict: Type,
): { key: TypeField; value: TypeField } | undefined => {
  const key = dict.fields.find((f) => f.name === "key");
  const value = dict.fields.find((f) => f.name === "value");
  if (key === undefined || value === undefined) return undefined;
  return { key, value };
};

export const dictionaryOfField = (
  field: TypeField,
  byName: Map<string, Type>,
): Type | undefined => {
  if (field.isMap !== true) return undefined;
  const dict = byName.get(field.base);
  return isDictionaryType(dict) ? dict : undefined;
};

export const persistedColumnFields = (
  type: Type,
  byName?: Map<string, Type>,
): TypeField[] => {
  if (byName !== undefined && isDictionaryType(type)) {
    const entry = dictionaryEntryFields(type);
    const valueName = entry?.value.base || entry?.value.type;
    const valueType = valueName === undefined ? undefined : byName.get(valueName);
    if (entry !== undefined && valueType !== undefined) {
      const extras = type.fields.filter((f) => f.name !== "key" && f.name !== "value");
      return columnFields([...extras, ...valueType.fields]);
    }
  }
  return columnFields(type.fields);
};

const roleColumn = (dict: Type, role: string, tableName: string): string => {
  const field = dict.fields.find((item) => item.name === role);
  const references = field?.references;
  if (typeof references === "string") {
    const [table, column] = references.split(".");
    if (table === tableName && column !== undefined && column.length > 0) {
      return column;
    }
  }
  return role;
};

export const dictionaryUniqueColumns = (
  type: Type,
  byName: Map<string, Type>,
): string[] => {
  for (const candidate of byName.values()) {
    for (const field of candidate.fields) {
      if (field.isMap !== true) continue;
      const dict = byName.get(field.base);
      if (!isDictionaryType(dict) || dict === undefined) continue;
      if (typeof field.references !== "string") continue;
      const [table, owner] = field.references.split(".");
      if (table !== type.name || owner === undefined || owner.length === 0) continue;
      return [owner, roleColumn(dict, "key", type.name)];
    }
  }
  return [];
};
