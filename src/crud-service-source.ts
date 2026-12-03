import type { Type } from "@deterministic-code/deterministic-generators-common/parser";
import {
  crudRoutineName,
  paramsOf,
  selectFieldsOf,
  setFieldsOf,
  type CmpName,
  type CrudAtom,
  type CrudMethod,
  type CrudParam,
  type SelectField,
} from "./crud-method.ts";

export type CrudSourceLang = "csharp" | "typescript" | "rust";

export type CrudSourceOptions = {
  lang: CrudSourceLang;
  parsed: CrudMethod;
  bound: Type;
  serviceName: string;
  typeName: string;
  methodName: string;
  convertFields: (name: string) => string;
  toNative: (specType: string) => string;
  procedures: boolean;
};

const cmp: Record<CmpName, { cs: string; ts: string; rs: string }> = {
  eq: { cs: "eq", ts: "eq", rs: "equals" },
  ne: { cs: "ne", ts: "ne", rs: "not_equals" },
  gt: { cs: "gt", ts: "gt", rs: "greater_than" },
  lt: { cs: "lt", ts: "lt", rs: "less_than" },
  ge: { cs: "ge", ts: "ge", rs: "greater_than_or_equal" },
  le: { cs: "le", ts: "le", rs: "less_than_or_equal" },
};

const ident = (options: CrudSourceOptions, field: string): string =>
  options.convertFields(field);

const aggName = (fn: string, lang: CrudSourceLang): string => {
  if (lang === "csharp") return fn[0]!.toUpperCase() + fn.slice(1);
  return fn;
};

const fieldExpr = (options: CrudSourceOptions, field: SelectField): string => {
  if (field.kind === "column") return `"${ident(options, field.field)}"`;
  const column = field.field === "*" ? "*" : ident(options, field.field);
  if (options.lang === "csharp") return `Aggregate.${aggName(field.fn, "csharp")}("${column}")`;
  if (options.lang === "rust") return `Aggregate::${field.fn}("${column}")`;
  return `Aggregate.${field.fn}("${column}")`;
};

const paramList = (options: CrudSourceOptions, params: CrudParam[]): string => {
  if (options.parsed.itemKeyed) {
    if (options.lang === "csharp") return `${options.typeName} item`;
    if (options.lang === "rust") return `item: ${options.typeName}`;
    return `item: ${options.typeName}`;
  }
  return params
    .map((param) => {
      const name = ident(options, param.field);
      const type = options.toNative(param.type);
      if (options.lang === "csharp") return `${type} ${name}`;
      if (options.lang === "rust") return `${name}: ${type}`;
      return `${name}: ${type}`;
    })
    .join(", ");
};

const returnType = (options: CrudSourceOptions): string => {
  const { parsed, typeName, lang, bound, toNative } = options;
  if (parsed.verb !== "get") {
    if (lang === "csharp") return `Task<${typeName}>`;
    if (lang === "rust") return `Result<${typeName}>`;
    return `Promise<${typeName}>`;
  }
  const inner = (): string => {
    if (parsed.aggregate !== undefined && parsed.groupBy.length === 0) {
      if (parsed.aggregate.fn === "count") return toNative("integer");
      return toNative(bound.fields.find((f) => f.name === parsed.aggregate!.field)?.type ?? "integer");
    }
    if (parsed.projection !== undefined) {
      return toNative(bound.fields.find((f) => f.name === parsed.projection)?.type ?? "string");
    }
    return typeName;
  };
  const core = inner();
  const list = parsed.single || (parsed.aggregate !== undefined && parsed.groupBy.length === 0);
  if (lang === "csharp") {
    if (list && parsed.projection === undefined && parsed.aggregate !== undefined && parsed.groupBy.length === 0) {
      return `Task<${core}>`;
    }
    if (parsed.single && parsed.aggregate === undefined) return `Task<${core}?>`;
    if (list && parsed.projection !== undefined && parsed.single) return `Task<${core}?>`;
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

const whereCs = (options: CrudSourceOptions, predicate: CrudAtom[]): string => {
  if (predicate.length === 0) return "null";
  const first = predicate[0]!;
  let expr = `new Where("${ident(options, first.field)}", ${cmp[first.op].cs}, Value.From(${ident(options, first.field)}))`;
  for (const atom of predicate.slice(1)) {
    expr += `.And("${ident(options, atom.field)}", ${cmp[atom.op].cs}, Value.From(${ident(options, atom.field)}))`;
  }
  return expr;
};

const whereTs = (options: CrudSourceOptions, predicate: CrudAtom[]): string => {
  if (predicate.length === 0) return "undefined";
  const first = predicate[0]!;
  let expr = `new Where("${ident(options, first.field)}", ${cmp[first.op].ts}, ${ident(options, first.field)})`;
  for (const atom of predicate.slice(1)) {
    expr += `.and("${ident(options, atom.field)}", ${cmp[atom.op].ts}, ${ident(options, atom.field)})`;
  }
  return expr;
};

const whereRs = (options: CrudSourceOptions, predicate: CrudAtom[]): string => {
  if (predicate.length === 0) return "None";
  const atom = (item: CrudAtom): string =>
    `Operator::${cmp[item.op].rs}("${ident(options, item.field)}", Value::from(${ident(options, item.field)}.clone()))`;
  if (predicate.length === 1) return `Where::new(${atom(predicate[0]!)})`;
  let expr = atom(predicate[0]!);
  for (const item of predicate.slice(1)) expr = `Operator::and(${expr}, ${atom(item)})`;
  return `Where::new(${expr})`;
};

const selectFieldsSrc = (options: CrudSourceOptions): string =>
  selectFieldsOf(options.parsed, options.bound)
    .map((field) => fieldExpr(options, field))
    .join(", ");

const orderSrc = (options: CrudSourceOptions): string => {
  const { parsed, lang } = options;
  if (parsed.orderBy.length === 0) return "";
  const items = parsed.orderBy.map((order) => {
    const col = ident(options, order.field);
    if (lang === "csharp") return `OrderBy.${order.direction === "desc" ? "Desc" : "Asc"}("${col}")`;
    if (lang === "rust") return `OrderBy::${order.direction}("${col}")`;
    return `OrderBy.${order.direction}("${col}")`;
  });
  return items.join(", ");
};

const routine = (options: CrudSourceOptions): string =>
  crudRoutineName(options.serviceName, options.parsed.name);

const execParamsCs = (options: CrudSourceOptions, params: CrudParam[]): string => {
  if (options.parsed.itemKeyed) {
    const fields = [
      ...setFieldsOf(options.parsed, options.bound),
      ...options.parsed.predicate.map((atom) => ({ name: atom.field })),
    ];
    if (fields.length === 0) {
      return setFieldsOf({ ...options.parsed, setFields: undefined, predicate: [] }, options.bound)
        .map((field) => `new Parameter("${ident(options, field.name)}", Value.From(item.${ident(options, field.name)}))`)
        .join(", ");
    }
    return fields
      .map((field) => `new Parameter("${ident(options, field.name)}", Value.From(item.${ident(options, field.name)}))`)
      .join(", ");
  }
  return params
    .map((param) => `new Parameter("${ident(options, param.field)}", Value.From(${ident(options, param.field)}))`)
    .join(", ");
};

const csharpSelect = (options: CrudSourceOptions, where: string): string => {
  const fields = selectFieldsSrc(options);
  const orders = orderSrc(options);
  const group = options.parsed.groupBy.map((field) => `"${ident(options, field)}"`).join(", ");
  const lines = [
    `            Table = "${options.typeName}",`,
    `            Fields = [${fields}],`,
  ];
  if (where !== "null") lines.push(`            Where = ${where},`);
  if (group.length > 0) lines.push(`            GroupBy = [${group}],`);
  if (orders.length > 0) lines.push(`            OrderBy = [${orders}],`);
  if (options.parsed.single || (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0)) {
    lines.push("            Limit = 1,");
  }
  return `        var query = new SelectStatement(new()\n        {\n${lines.join("\n")}\n        });`;
};

const csharpBody = (options: CrudSourceOptions, params: CrudParam[]): string[] => {
  const where = whereCs(options, options.parsed.predicate);
  if (options.procedures) {
    const exec = `        var query = new ExecuteStoredProcedureStatement("${routine(options)}", [${execParamsCs(options, params)}]);`;
    if (options.parsed.verb === "get") return csharpGet(options, exec, true);
    if (options.parsed.itemKeyed) {
      return [exec, "        await foreach (var _ in repository.Read(query)) { }", "        return item;"];
    }
    return [
      exec,
      "        await foreach (var _ in repository.Read(query)) { }",
      `        return new ${options.typeName}();`,
    ];
  }
  if (options.parsed.verb === "get") {
    return csharpGet(options, csharpSelect(options, where), false);
  }
  if (options.parsed.verb === "update") {
    if (options.parsed.itemKeyed) {
      return ["        await repository.Update(item);", "        return item;"];
    }
    const sets = setFieldsOf(options.parsed, options.bound);
    const setParams = sets
      .map((field) => `new Parameter("${ident(options, field.name)}", Value.From(${ident(options, field.name)}))`)
      .join(", ");
    const init = sets
      .map((field) => `${ident(options, field.name)} = ${ident(options, field.name)}`)
      .join(", ");
    return [
      `        var statement = new UpdateStatement("${options.typeName}", [${setParams}], ${where});`,
      `        var item = new ${options.typeName} { ${init} };`,
      "        await repository.Update(item, statement.Where);",
      "        return item;",
    ];
  }
  if (options.parsed.itemKeyed) {
    return ["        await repository.Delete(item);", "        return item;"];
  }
  return [
    `        var statement = new DeleteStatement("${options.typeName}", ${where});`,
    `        var item = new ${options.typeName}();`,
    "        await repository.Delete(item, statement.Where);",
    "        return item;",
  ];
};

const csharpGet = (options: CrudSourceOptions, query: string, _proc: boolean): string[] => {
  const proj = options.parsed.projection;
  if (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0) {
    return [query, "        await foreach (var row in repository.Read(query)) { }", "        return default;"];
  }
  if (options.parsed.single && proj === undefined) {
    return [query, "        return await repository.ReadSingle(query);"];
  }
  if (proj !== undefined) {
    const prop = ident(options, proj);
    if (options.parsed.single) {
      return [
        query,
        "        var row = await repository.ReadSingle(query);",
        `        return row?.${prop};`,
      ];
    }
    return [
      query,
      `        var rows = new List<${options.toNative(options.bound.fields.find((f) => f.name === proj)?.type ?? "string")}>();`,
      "        await foreach (var row in repository.Read(query))",
      `            rows.Add(row.${prop});`,
      "        return rows;",
    ];
  }
  return [
    query,
    `        var rows = new List<${options.typeName}>();`,
    "        await foreach (var row in repository.Read(query))",
    "            rows.Add(row);",
    "        return rows;",
  ];
};

const tsBody = (options: CrudSourceOptions, params: CrudParam[]): string[] => {
  const where = whereTs(options, options.parsed.predicate);
  if (options.procedures) {
    const exec = `    const query = new ExecuteStoredProcedureStatement("${routine(options)}", [${params
      .map((param) => `{ name: "${ident(options, param.field)}", value: ${ident(options, param.field)} }`)
      .join(", ")}]);`;
    return tsGetOrWrite(options, exec);
  }
  if (options.parsed.verb === "get") {
    const fields = selectFieldsSrc(options);
    const orders = orderSrc(options);
    const group = options.parsed.groupBy.map((field) => `"${ident(options, field)}"`).join(", ");
    const parts = [`table: "${options.typeName}"`, `fields: [${fields}]`];
    if (where !== "undefined") parts.push(`where: ${where}`);
    if (group.length > 0) parts.push(`groupBy: [${group}]`);
    if (orders.length > 0) parts.push(`orderBy: [${orders}]`);
    if (options.parsed.single || (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0)) {
      parts.push("limit: 1");
    }
    return tsGetOrWrite(options, `    const query = new SelectStatement({ ${parts.join(", ")} });`);
  }
  if (options.parsed.verb === "update") {
    if (options.parsed.itemKeyed) return ["    await this.repository.update(item);", "    return item;"];
    const sets = setFieldsOf(options.parsed, options.bound);
    const setParams = sets
      .map((field) => `{ name: "${ident(options, field.name)}", value: ${ident(options, field.name)} }`)
      .join(", ");
    const assign = sets
      .map((field) => `${ident(options, field.name)}: ${ident(options, field.name)}`)
      .join(", ");
    return [
      `    const statement = new UpdateStatement("${options.typeName}", [${setParams}], ${where});`,
      `    const item = { ${assign} } as ${options.typeName};`,
      "    await this.repository.update(item, statement.where);",
      "    return item;",
    ];
  }
  if (options.parsed.itemKeyed) return ["    await this.repository.delete(item);", "    return item;"];
  return [
    `    const statement = new DeleteStatement("${options.typeName}", ${where});`,
    `    const item = {} as ${options.typeName};`,
    "    await this.repository.delete(item, statement.where);",
    "    return item;",
  ];
};

const tsGetOrWrite = (options: CrudSourceOptions, query: string): string[] => {
  if (options.parsed.verb !== "get") {
    if (options.parsed.itemKeyed) return [query, "    for await (const _ of this.repository.read(query)) { /* executed */ }", "    return item;"];
    return [query, "    for await (const _ of this.repository.read(query)) { /* executed */ }", `    return {} as ${options.typeName};`];
  }
  const proj = options.parsed.projection;
  if (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0) {
    return [query, "    for await (const row of this.repository.read(query)) { void row; }", "    return 0 as never;"];
  }
  if (options.parsed.single && proj === undefined) {
    return [query, "    return this.repository.readSingle(query);"];
  }
  if (proj !== undefined) {
    const prop = ident(options, proj);
    if (options.parsed.single) {
      return [query, "    const row = await this.repository.readSingle(query);", `    return row?.${prop};`];
    }
    return [
      query,
      `    const rows: Array<${options.toNative(options.bound.fields.find((f) => f.name === proj)?.type ?? "string")}> = [];`,
      "    for await (const row of this.repository.read(query)) rows.push(row." + prop + ");",
      "    return rows;",
    ];
  }
  return [
    query,
    `    const rows: ${options.typeName}[] = [];`,
    "    for await (const row of this.repository.read(query)) rows.push(row);",
    "    return rows;",
  ];
};

const rustBody = (options: CrudSourceOptions, params: CrudParam[]): string[] => {
  const where = whereRs(options, options.parsed.predicate);
  if (options.procedures) {
    const execParams = params
      .map((param) => `Parameter::new("${ident(options, param.field)}", Value::from(${ident(options, param.field)}.clone()))`)
      .join(", ");
    const exec = `        let query = ExecuteStoredProcedureStatement::new("${routine(options)}", &[${execParams}]);`;
    return rustGetOrWrite(options, exec, true);
  }
  if (options.parsed.verb === "get") {
    const fields = selectFieldsSrc(options);
    const orders = orderSrc(options);
    const group = options.parsed.groupBy.map((field) => `"${ident(options, field)}"`).join(", ");
    const whereBind = where === "None" ? [] : [`        let clause = ${where};`];
    const opts = [
      `            table: "${options.typeName}",`,
      `            fields: &[${fields}],`,
      "            aliases: &[],",
      `            where_clause: ${where === "None" ? "None" : "Some(&clause)"},`,
      "            joins: &[],",
      `            group_by: &[${group}],`,
      "            having: None,",
      `            order_by: &[${orders}],`,
      `            limit: ${options.parsed.single || (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0) ? "Some(1)" : "None"},`,
      "            distinct: false,",
      "            offset: None,",
    ];
    return rustGetOrWrite(
      options,
      [...whereBind, "        let query = SelectStatement::new(SelectStatementOptions {", ...opts, "        });"].join("\n"),
      false,
    );
  }
  if (options.parsed.verb === "update") {
    if (options.parsed.itemKeyed) {
      return ["        self.repository.update(item.clone(), None).await?;", "        Ok(item)"];
    }
    const sets = setFieldsOf(options.parsed, options.bound);
    const setParams = sets
      .map((field) => `Parameter::new("${ident(options, field.name)}", Value::from(${ident(options, field.name)}.clone()))`)
      .join(", ");
    return [
      `        let clause = ${where};`,
      `        let _statement = UpdateStatement::new("${options.typeName}", &[${setParams}], Some(&clause));`,
      "        self.repository.update(item, Some(&clause)).await?;",
    ];
  }
  if (options.parsed.itemKeyed) {
    return ["        self.repository.delete(item.clone(), None).await?;", "        Ok(item)"];
  }
  return [
    `        let clause = ${where};`,
    `        let _statement = DeleteStatement::new("${options.typeName}", Some(&clause));`,
    "        self.repository.delete(item, Some(&clause)).await?;",
  ];
};

const rustGetOrWrite = (options: CrudSourceOptions, query: string, proc: boolean): string[] => {
  if (options.parsed.verb !== "get") {
    return [
      query,
      "        let _ = self.repository.read(Some(&query), None);",
      options.parsed.itemKeyed ? "        Ok(item)" : `        Ok(${options.typeName}::default())`,
    ];
  }
  const lines = query.split("\n");
  if (options.parsed.aggregate !== undefined && options.parsed.groupBy.length === 0) {
    return [...lines, "        let _ = self.repository.read(Some(&query), None);", "        Ok(Default::default())"];
  }
  if (options.parsed.single && options.parsed.projection === undefined) {
    return [...lines, "        self.repository.read_single(Some(&query), None).await"];
  }
  const proj = options.parsed.projection;
  if (proj !== undefined) {
    const prop = ident(options, proj);
    if (options.parsed.single) {
      return [
        ...lines,
        "        Ok(self.repository.read_single(Some(&query), None).await?.map(|row| row." + prop + "))",
      ];
    }
    return [
      ...lines,
      "        let rows = self.repository.read(Some(&query), None).try_collect::<Vec<_>>().await?;",
      `        Ok(rows.into_iter().map(|row| row.${prop}).collect())`,
    ];
  }
  return [
    ...lines,
    "        self.repository.read(Some(&query), None).try_collect().await",
  ];
};

const rustUpdateNeedsItem = (options: CrudSourceOptions): boolean =>
  options.parsed.verb !== "get" && !options.parsed.itemKeyed && !options.procedures;

export const crudMethodSource = (options: CrudSourceOptions): string => {
  const params = paramsOf(options.parsed, options.bound);
  const extra =
    rustUpdateNeedsItem(options) && options.lang === "rust"
      ? [`item: ${options.typeName}`, paramList(options, params)].filter((part) => part.length > 0).join(", ")
      : paramList(options, params);
  const ret = returnType(options);
  if (options.lang === "csharp") {
    const body = csharpBody(options, params).join("\n");
    return `    public async ${ret} ${options.methodName}(${extra})\n    {\n${body}\n    }`;
  }
  if (options.lang === "typescript") {
    const body = tsBody(options, params).join("\n");
    return `  async ${options.methodName}(${extra}): ${ret} {\n${body}\n  }`;
  }
  const body = rustBody(options, params).join("\n");
  return `    pub async fn ${options.methodName}(&self, ${extra}) -> ${ret} {\n${body}\n    }`;
};
