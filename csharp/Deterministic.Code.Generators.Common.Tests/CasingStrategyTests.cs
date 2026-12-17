using Deterministic.Code.Generators.Common;

namespace Deterministic.Code.Generators.Common.Tests;

public class CasingStrategyTests
{
    static readonly string[] Formats = ["Camel", "Pascal", "Snake", "Kebab"];
    static readonly string[] Leaves = ["file_names", "types", "fields", "directories"];
    static readonly Dictionary<string, Dictionary<string, string>> Expected = new()
    {
        ["notification_type"] = Map("notificationType", "NotificationType", "notification_type", "notification-type"),
        ["notification-type"] = Map("notificationType", "NotificationType", "notification_type", "notification-type"),
        ["notificationType"] = Map("notificationType", "NotificationType", "notification_type", "notification-type"),
        ["NotificationType"] = Map("notificationType", "NotificationType", "notification_type", "notification-type"),
        ["role_id"] = Map("roleId", "RoleId", "role_id", "role-id"),
        ["xml_http_request"] = Map("xmlHttpRequest", "XmlHttpRequest", "xml_http_request", "xml-http-request"),
        ["HTTPResponse"] = Map("httpResponse", "HttpResponse", "http_response", "http-response"),
        ["user"] = Map("user", "User", "user", "user"),
        ["a"] = Map("a", "A", "a", "a"),
    };

    static Dictionary<string, string> Map(string camel, string pascal, string snake, string kebab) =>
        new()
        {
            ["Camel"] = camel,
            ["Pascal"] = pascal,
            ["Snake"] = snake,
            ["Kebab"] = kebab,
        };

    static string Convert(CasingStrategy casing, string leaf, string text) => leaf switch
    {
        "file_names" => casing.ConvertFileName(text),
        "types" => casing.ConvertTypes(text),
        "fields" => casing.ConvertFields(text),
        "directories" => casing.ConvertDirectories(text),
        _ => throw new InvalidOperationException(leaf),
    };

    public static IEnumerable<object[]> ConversionCases()
    {
        foreach (var input in Expected.Keys)
            foreach (var format in Formats)
                foreach (var leaf in Leaves)
                    yield return [input, format, leaf];
    }

    [Theory]
    [MemberData(nameof(ConversionCases))]
    public void ConvertsMatrix(string input, string format, string leaf)
    {
        var casing = CasingStrategy.Create("typescript", new Dictionary<string, string>
        {
            [$"languages.typescript.casing.{leaf}"] = format,
        });
        Assert.Equal(Expected[input][format], Convert(casing, leaf, input));
    }

    [Fact]
    public void ReturnsEmptyUnchanged()
    {
        foreach (var format in Formats)
        foreach (var leaf in Leaves)
        {
            var casing = CasingStrategy.Create("typescript", new Dictionary<string, string>
            {
                [$"languages.typescript.casing.{leaf}"] = format,
            });
            Assert.Equal("", Convert(casing, leaf, ""));
        }
    }

    [Fact]
    public void ReturnsSpaceUnchanged()
    {
        foreach (var format in Formats)
        foreach (var leaf in Leaves)
        {
            var casing = CasingStrategy.Create("typescript", new Dictionary<string, string>
            {
                [$"languages.typescript.casing.{leaf}"] = format,
            });
            Assert.Equal(" ", Convert(casing, leaf, " "));
        }
    }

    [Theory]
    [InlineData("typescript", "notificationType", "NotificationType", "notification_type", "notificationType")]
    [InlineData("javascript", "notificationType", "NotificationType", "notificationType", "notificationType")]
    [InlineData("csharp", "NotificationType", "NotificationType", "NotificationType", "NotificationType")]
    [InlineData("java", "notificationType", "NotificationType", "notificationType", "notificationType")]
    [InlineData("python", "notificationType", "NotificationType", "notification_type", "notificationType")]
    [InlineData("rust", "notificationType", "NotificationType", "notification_type", "notificationType")]
    [InlineData("sql", "notification_type", "notification_type", "notification_type", "notification_type")]
    [InlineData("openapi", "notification-type", "NotificationType", "notificationType", "notification-type")]
    public void UsesLanguageDefaults(string language, string file, string type, string field, string directory)
    {
        var casing = CasingStrategy.Create(language);
        Assert.Equal(file, casing.ConvertFileName("notification_type"));
        Assert.Equal(type, casing.ConvertTypes("notification_type"));
        Assert.Equal(field, casing.ConvertFields("notification_type"));
        Assert.Equal(directory, casing.ConvertDirectories("notification_type"));
    }

    [Fact]
    public void TreatsAutoAsOmitted()
    {
        var omitted = CasingStrategy.Create("typescript");
        var explicitAuto = CasingStrategy.Create("typescript", new Dictionary<string, string>
        {
            ["languages.typescript.casing.file_names"] = "Auto",
            ["languages.typescript.casing.types"] = "auto",
            ["languages.typescript.casing.fields"] = "AUTO",
            ["languages.typescript.casing.directories"] = "Auto",
        });
        Assert.Equal(omitted.ConvertFileName("project_setting"), explicitAuto.ConvertFileName("project_setting"));
        Assert.Equal(omitted.ConvertTypes("project_setting"), explicitAuto.ConvertTypes("project_setting"));
        Assert.Equal(omitted.ConvertFields("project_setting"), explicitAuto.ConvertFields("project_setting"));
        Assert.Equal(omitted.ConvertDirectories("project_setting"), explicitAuto.ConvertDirectories("project_setting"));
    }

    [Fact]
    public void TreatsEmptySettingsAsAuto()
    {
        var omitted = CasingStrategy.Create("typescript");
        var blank = CasingStrategy.Create("typescript", new Dictionary<string, string>
        {
            ["languages.typescript.casing.file_names"] = "",
            ["languages.typescript.casing.types"] = "",
            ["languages.typescript.casing.fields"] = "",
            ["languages.typescript.casing.directories"] = "",
        });
        Assert.Equal(omitted.ConvertFileName("role_id"), blank.ConvertFileName("role_id"));
        Assert.Equal(omitted.ConvertTypes("role_id"), blank.ConvertTypes("role_id"));
        Assert.Equal(omitted.ConvertFields("role_id"), blank.ConvertFields("role_id"));
        Assert.Equal(omitted.ConvertDirectories("role_id"), blank.ConvertDirectories("role_id"));
    }

    [Fact]
    public void ResolvesLanguageAliases()
    {
        Assert.Equal(
            CasingStrategy.Create("typescript").ConvertFields("role_id"),
            CasingStrategy.Create("ts").ConvertFields("role_id"));
        Assert.Equal(
            CasingStrategy.Create("typescript").ConvertFields("role_id"),
            CasingStrategy.Create("TypeScript").ConvertFields("role_id"));
        Assert.Equal(
            CasingStrategy.Create("javascript").ConvertFields("role_id"),
            CasingStrategy.Create("js").ConvertFields("role_id"));
        Assert.Equal(
            CasingStrategy.Create("python").ConvertFields("role_id"),
            CasingStrategy.Create("py").ConvertFields("role_id"));
        Assert.Equal("RoleId", CasingStrategy.Create("C#").ConvertFields("role_id"));
        Assert.Equal("RoleId", CasingStrategy.Create("cs").ConvertFields("role_id"));
        Assert.Equal("RoleId", CasingStrategy.Create("c_sharp").ConvertFields("role_id"));
        Assert.Equal("userService", CasingStrategy.Create("rs").ConvertFileName("user_service"));
    }

    [Fact]
    public void AppliesPerLeafOverrides()
    {
        var casing = CasingStrategy.Create("typescript", new Dictionary<string, string>
        {
            ["languages.typescript.casing.file_names"] = "Pascal",
            ["languages.typescript.casing.fields"] = "Camel",
        });
        Assert.Equal("NotificationType", casing.ConvertFileName("notification_type"));
        Assert.Equal("NotificationType", casing.ConvertTypes("notification_type"));
        Assert.Equal("notificationType", casing.ConvertFields("notification_type"));
        Assert.Equal("notificationType", casing.ConvertDirectories("notification_type"));
    }

    [Fact]
    public void AcceptsNamedOverrides()
    {
        var casing = CasingStrategy.Create("rust", new Dictionary<string, string>
        {
            ["languages.rust.casing.file_names"] = "Snake",
            ["languages.rust.casing.types"] = "Kebab",
            ["languages.rust.casing.fields"] = "Pascal",
            ["languages.rust.casing.directories"] = "Camel",
        });
        Assert.Equal("notification_type", casing.ConvertFileName("NotificationType"));
        Assert.Equal("notification-type", casing.ConvertTypes("notification_type"));
        Assert.Equal("NotificationType", casing.ConvertFields("notification_type"));
        Assert.Equal("notificationType", casing.ConvertDirectories("notification_type"));
    }

    [Fact]
    public void ReadsDottedSettingsKeys()
    {
        var casing = CasingStrategy.Create("typescript", new Dictionary<string, string>
        {
            ["languages.typescript.casing.file_names"] = "Kebab",
            ["languages.typescript.casing.types"] = "Snake",
            ["languages.typescript.casing.fields"] = "Pascal",
            ["languages.typescript.casing.directories"] = "Pascal",
        });
        Assert.Equal("user-summary", casing.ConvertFileName("user_summary"));
        Assert.Equal("user_summary", casing.ConvertTypes("user_summary"));
        Assert.Equal("UserSummary", casing.ConvertFields("user_summary"));
        Assert.Equal("UserSummary", casing.ConvertDirectories("user_summary"));
    }

    [Fact]
    public void ThrowsOnUnknownLanguage()
    {
        var error = Assert.Throws<InvalidOperationException>(() => CasingStrategy.Create("cobol"));
        Assert.Contains("unknown language \"cobol\"", error.Message);
    }

    [Theory]
    [InlineData("file_names")]
    [InlineData("types")]
    [InlineData("fields")]
    [InlineData("directories")]
    public void ThrowsOnUnknownCaseFormat(string leaf)
    {
        var error = Assert.Throws<InvalidOperationException>(() =>
            CasingStrategy.Create("typescript", new Dictionary<string, string>
            {
                [$"languages.typescript.casing.{leaf}"] = "screaming",
            }));
        Assert.Contains($"{leaf} must be one of", error.Message);
    }

    [Fact]
    public void ReadsCustomPrefixWithSqlDefaults()
    {
        var casing = CasingStrategy.Create(
            "sql",
            new Dictionary<string, string>
            {
                ["datasource.casing.types"] = "Pascal",
                ["datasource.casing.fields"] = "Camel",
            },
            "datasource.casing");
        Assert.Equal("NotificationType", casing.ConvertTypes("notification_type"));
        Assert.Equal("channelName", casing.ConvertFields("channel_name"));
        Assert.Equal("notification_type", casing.ConvertFileName("notification_type"));
        Assert.Equal("notification_type", casing.ConvertDirectories("notification_type"));
    }

    [Fact]
    public void ThrowsWithCustomPrefixInErrorPath()
    {
        var error = Assert.Throws<InvalidOperationException>(() =>
            CasingStrategy.Create(
                "sql",
                new Dictionary<string, string> { ["datasource.casing.types"] = "screaming" },
                "datasource.casing"));
        Assert.Contains("datasource.casing.types must be one of", error.Message);
    }

    [Fact]
    public void IgnoresLanguagePrefixWhenCustomPrefixIsSet()
    {
        var casing = CasingStrategy.Create(
            "sql",
            new Dictionary<string, string>
            {
                ["languages.sql.casing.types"] = "Pascal",
                ["datasource.casing.types"] = "Kebab",
            },
            "datasource.casing");
        Assert.Equal("notification-type", casing.ConvertTypes("notification_type"));
    }
}
