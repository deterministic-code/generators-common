namespace Deterministic.Code.Generators.Common;

public sealed class CasingStrategy
{
    static readonly string[] Formats = ["Camel", "Pascal", "Snake", "Kebab", "Auto"];
    static readonly Dictionary<string, string> ParseCase = new(StringComparer.OrdinalIgnoreCase)
    {
        ["camel"] = "Camel",
        ["pascal"] = "Pascal",
        ["snake"] = "Snake",
        ["kebab"] = "Kebab",
        ["auto"] = "Auto",
    };
    static readonly Dictionary<string, (string FileNames, string Types, string Fields, string Directories)> LanguageDefaults =
        new(StringComparer.Ordinal)
        {
            ["typescript"] = ("Camel", "Pascal", "Snake", "Camel"),
            ["javascript"] = ("Camel", "Pascal", "Camel", "Camel"),
            ["csharp"] = ("Pascal", "Pascal", "Pascal", "Pascal"),
            ["java"] = ("Camel", "Pascal", "Camel", "Camel"),
            ["python"] = ("Camel", "Pascal", "Snake", "Camel"),
            ["rust"] = ("Camel", "Pascal", "Snake", "Camel"),
            ["sql"] = ("Snake", "Snake", "Snake", "Snake"),
            ["openapi"] = ("Kebab", "Pascal", "Camel", "Kebab"),
        };
    static readonly Dictionary<string, string> LanguageAliases = new(StringComparer.Ordinal)
    {
        ["ts"] = "typescript",
        ["typescript"] = "typescript",
        ["js"] = "javascript",
        ["javascript"] = "javascript",
        ["py"] = "python",
        ["python"] = "python",
        ["cs"] = "csharp",
        ["csharp"] = "csharp",
        ["c#"] = "csharp",
        ["java"] = "java",
        ["rs"] = "rust",
        ["rust"] = "rust",
        ["sql"] = "sql",
        ["openapi"] = "openapi",
    };

    readonly string fileNames;
    readonly string types;
    readonly string fields;
    readonly string directories;

    CasingStrategy(string fileNames, string types, string fields, string directories) =>
        (this.fileNames, this.types, this.fields, this.directories) = (fileNames, types, fields, directories);

    public string ConvertFileName(string text) => ToCase(text, fileNames);
    public string ConvertTypes(string text) => ToCase(text, types);
    public string ConvertFields(string text) => ToCase(text, fields);
    public string ConvertDirectories(string text) => ToCase(text, directories);

    public static CasingStrategy Create(string language) =>
        Create(language, new Dictionary<string, string>());

    public static CasingStrategy Create(
        string language,
        IReadOnlyDictionary<string, string> settings,
        string? prefix = null)
    {
        var lang = ResolveLanguage(language);
        var defaults = LanguageDefaults[lang];
        var key = prefix ?? $"languages.{lang}.casing";
        return new(
            Leaf(Parse(Get(settings, $"{key}.file_names"), $"{key}.file_names"), defaults.FileNames),
            Leaf(Parse(Get(settings, $"{key}.types"), $"{key}.types"), defaults.Types),
            Leaf(Parse(Get(settings, $"{key}.fields"), $"{key}.fields"), defaults.Fields),
            Leaf(Parse(Get(settings, $"{key}.directories"), $"{key}.directories"), defaults.Directories));
    }

    static string ResolveLanguage(string language)
    {
        var key = language.ToLowerInvariant().Replace(" ", "").Replace("_", "");
        if (LanguageAliases.TryGetValue(key, out var resolved)
            || LanguageAliases.TryGetValue(language.ToLowerInvariant(), out resolved))
            return resolved;
        throw new InvalidOperationException(
            $"createCasingStrategy: unknown language \"{language}\". Valid: {string.Join(", ", LanguageDefaults.Keys)}.");
    }

    static string Leaf(string overrideFormat, string fallback) =>
        overrideFormat == "Auto" ? fallback : overrideFormat;

    static string Parse(string? raw, string path)
    {
        if (string.IsNullOrEmpty(raw)) return "Auto";
        return ParseCase.TryGetValue(raw, out var parsed)
            ? parsed
            : throw new InvalidOperationException(
                $"{path} must be one of [{string.Join(", ", Formats)}] (got \"{raw}\").");
    }

    static string? Get(IReadOnlyDictionary<string, string> settings, string key) =>
        settings.TryGetValue(key, out var value) ? value : null;

    static string ToCase(string name, string format)
    {
        var words = Words(name);
        if (words.Count == 0) return name;
        return format == "Camel"
            ? string.Concat(words.Select((w, i) => i == 0 ? w : Cap(w)))
            : format == "Pascal"
            ? string.Concat(words.Select(Cap))
            : format == "Snake"
            ? string.Join("_", words)
            : string.Join("-", words);
    }

    static List<string> Words(string name) =>
        System.Text.RegularExpressions.Regex.Replace(
            System.Text.RegularExpressions.Regex.Replace(
                System.Text.RegularExpressions.Regex.Replace(name, @"([a-z0-9])([A-Z])", "$1 $2"),
                @"([A-Z]+)([A-Z][a-z])", "$1 $2"),
            @"[_\-.]+", " ")
        .Trim()
        .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
        .Select(w => w.ToLowerInvariant())
        .ToList();

    static string Cap(string word) =>
        word.Length == 0 ? word : char.ToUpperInvariant(word[0]) + word[1..];
}
