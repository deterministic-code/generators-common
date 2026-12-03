import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Type, TypeField } from "@deterministic-code/deterministic-generators-common/parser";
import { crudMethod } from "./crud-method.ts";
import { crudMethodSource } from "./crud-service-source.ts";

const field = (name: string, extras: Partial<TypeField> = {}): TypeField => ({
  name,
  type: extras.type ?? "string",
  kind: "primitive",
  base: extras.base ?? extras.type ?? "string",
  isArray: false,
  isNullable: false,
  ...extras,
});

const contact = (): Type => ({
  name: "contact",
  tags: ["datasource_type"],
  kind: "inherit",
  inherits: "set",
  fields: [
    field("id", { type: "integer", isId: true }),
    field("email"),
    field("name"),
    field("last_name"),
    field("age", { type: "integer" }),
  ],
});

const pascal = (text: string): string =>
  text.split("_").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("");

const source = (name: string, input: string, output: string, procedures = false): string =>
  crudMethodSource({
    lang: "csharp",
    parsed: crudMethod({ name, input, output }, contact()),
    bound: contact(),
    serviceName: "contacts",
    typeName: "Contact",
    methodName: pascal(name),
    convertFields: pascal,
    toNative: (type) => (type === "integer" ? "long" : type),
    procedures,
  });

describe("crudMethodSource statements", () => {
  it("emits SelectStatement for get_by_id", () => {
    const text = source("get_by_id", "integer", "contact[]");
    assert.match(text, /new SelectStatement/);
    assert.match(text, /Where\("Id", eq, Value\.From\(Id\)\)/);
  });

  it("emits And and OrderBy.Desc", () => {
    const text = source(
      "get_by_name_and_last_name_order_by_name_desc",
      "string",
      "contact[]",
    );
    assert.match(text, /\.And\("LastName", eq, Value\.From\(LastName\)\)/);
    assert.match(text, /OrderBy\.Desc\("Name"\)/);
  });

  it("emits UpdateStatement for update_by_email", () => {
    const text = source("update_by_email", "string", "contact");
    assert.match(text, /new UpdateStatement/);
    assert.match(text, /Where\("Email", eq/);
    assert.doesNotMatch(text, /new Parameter\("Email"/);
  });

  it("emits Aggregate.Count and ExecuteStoredProcedureStatement", () => {
    const count = source("get_count_by_greater_than_age", "integer", "integer");
    assert.match(count, /Aggregate\.Count\("\*"\)/);
    const proc = source("get_by_id", "integer", "contact[]", true);
    assert.match(proc, /new ExecuteStoredProcedureStatement\("contacts_get_by_id"/);
  });
});
