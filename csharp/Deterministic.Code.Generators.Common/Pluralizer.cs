using System.Text.RegularExpressions;

namespace Deterministic.Code.Generators.Common;

public sealed class Pluralizer
{
    static readonly HashSet<string> Uncountable =
        ["analytics", "news", "series", "sheep", "fish", "species", "deer"];
    static readonly Dictionary<string, string> Irregular = new()
    {
        ["person"] = "people",
        ["child"] = "children",
        ["man"] = "men",
        ["woman"] = "women",
        ["mouse"] = "mice",
        ["leaf"] = "leaves",
        ["knife"] = "knives",
        ["goose"] = "geese",
        ["tooth"] = "teeth",
        ["foot"] = "feet",
        ["ox"] = "oxen",
    };
    static readonly Dictionary<string, string> IrregularSingular =
        Irregular.ToDictionary(pair => pair.Value, pair => pair.Key);

    public string Singular(string name) => LastToken(name, WordSingular);
    public string Plural(string name) => LastToken(name, WordPlural);

    static string LastToken(string name, Func<string, string> convert) =>
        name.Length == 0 ? name : Regex.Replace(name, "[^_]+$", match => convert(match.Value));

    static string WordPlural(string word)
    {
        var lower = word.ToLowerInvariant();
        if (Uncountable.Contains(lower) || IrregularSingular.ContainsKey(lower)) return word;
        if (Irregular.TryGetValue(lower, out var plural)) return Restore(word, plural);
        if (ConsonantY(lower)) return Restore(word, lower[..^1] + "ies");
        if (lower.EndsWith('s')) return word;
        return Restore(word, lower + "s");
    }

    static string WordSingular(string word)
    {
        var lower = word.ToLowerInvariant();
        if (Uncountable.Contains(lower) || Irregular.ContainsKey(lower)) return word;
        if (IrregularSingular.TryGetValue(lower, out var singular)) return Restore(word, singular);
        if (Yies(lower)) return Restore(word, lower[..^3] + "y");
        if (lower.EndsWith('s')) return Restore(word, lower[..^1]);
        return word;
    }

    static bool Yies(string word) =>
        word.Length >= 4 && word.EndsWith("ies") && Consonant(word[^4]);

    static bool ConsonantY(string word) =>
        word.Length >= 2 && word.EndsWith('y') && Consonant(word[^2]);

    static bool Consonant(char c) => char.IsLetter(c) && !"aeiou".Contains(c);

    static string Restore(string original, string result) =>
        original.Length == 0 || !char.IsUpper(original[0])
            ? result
            : char.ToUpperInvariant(result[0]) + result[1..];
}
