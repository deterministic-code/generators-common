# @deterministic-code/generators-common

Shared generator helpers used by the language generator packs. TypeScript is `@deterministic-code/generators-common`. C# is `Deterministic.Code.Generators.Common`. Rust is `generators_common`.

Casing lives here (`createCasingStrategy` / `CasingStrategy.Create` / `create_casing_strategy`, plus datasource naming and last-token pluralize). The specification parser lives in [`deterministic-generators-common`](https://github.com/deterministic-code/deterministic-generators-common). HTTP param/segment casing stays in each language pack.

`GenerateEntry` content may include optional `attributes` for generation-time reference checks (`ReferenceVerifier` / `verifyEntries` / `finalizeEntries`). `finalizeEntries` also checks that declared export/use names appear in file text. Writers must strip attributes before emitting files.

`Paths` (`./paths`) is output layout: type and repository directories, and plural repository stems. Casing stays on `ICasingStrategy`.

Pack-specific modules stay in each repo:

- `type-converter` / `type-converters` — native type mapping per language
