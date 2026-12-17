using Deterministic.Code.Generators.Common;

namespace Deterministic.Code.Generators.Common.Tests;

public class DatasourceNamingTests
{
    const string Entity = "notification_type";
    const string Field = "channel_name";

    static Dictionary<string, string> SettingsFor(string leaf, string format, string pluralize = "on")
    {
        var settings = new Dictionary<string, string> { [$"datasource.casing.{leaf}"] = format };
        if (pluralize == "off") settings["datasource.pluralize_datatable_names"] = "false";
        return settings;
    }

    [Fact]
    public void UsesSqlSnakeDefaultsAndLastTokenPluralize()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>());
        Assert.Equal("notification_types", naming.ResolveTable(Entity));
        Assert.Equal("users", naming.ResolveTable("user"));
        Assert.Equal("channel_name", naming.ColumnName(Field));
        Assert.Equal("channel_name", naming.ResolveColumn(Field));
        Assert.Equal("notification_types", naming.PhysicalStem(Entity));
        Assert.Equal("notification_types", naming.TableName("notification_types"));
    }

    [Theory]
    [InlineData("Camel", "on", "notificationTypes", "users")]
    [InlineData("Pascal", "on", "NotificationTypes", "Users")]
    [InlineData("Snake", "on", "notification_types", "users")]
    [InlineData("Kebab", "on", "notification-types", "users")]
    [InlineData("Camel", "off", "notificationType", "user")]
    [InlineData("Pascal", "off", "NotificationType", "User")]
    [InlineData("Snake", "off", "notification_type", "user")]
    [InlineData("Kebab", "off", "notification-type", "user")]
    public void TypesMatrix(string format, string pluralize, string table, string userTable)
    {
        var naming = DatasourceNaming.Create(SettingsFor("types", format, pluralize));
        Assert.Equal(table, naming.ResolveTable(Entity));
        Assert.Equal(userTable, naming.ResolveTable("user"));
        Assert.Equal("channel_name", naming.ColumnName(Field));
    }

    [Theory]
    [InlineData("Camel", "channelName", "roleId")]
    [InlineData("Pascal", "ChannelName", "RoleId")]
    [InlineData("Snake", "channel_name", "role_id")]
    [InlineData("Kebab", "channel-name", "role-id")]
    public void FieldsMatrix(string format, string channel, string role)
    {
        var naming = DatasourceNaming.Create(SettingsFor("fields", format));
        Assert.Equal(channel, naming.ColumnName("channel_name"));
        Assert.Equal(channel, naming.ResolveColumn("channel_name"));
        Assert.Equal(role, naming.ColumnName("role_id"));
        Assert.Equal("notification_types", naming.ResolveTable(Entity));
    }

    [Fact]
    public void TreatsAutoAndEmptyAsOmitted()
    {
        var omitted = DatasourceNaming.Create(new Dictionary<string, string>());
        var explicitAuto = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.casing.types"] = "auto",
            ["datasource.casing.fields"] = "AUTO",
        });
        Assert.Equal(omitted.ResolveTable(Entity), explicitAuto.ResolveTable(Entity));
        Assert.Equal(omitted.ColumnName(Field), explicitAuto.ColumnName(Field));
    }

    [Fact]
    public void IgnoresLanguagesSqlCasingKeys()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["languages.sql.casing.types"] = "Pascal",
            ["languages.sql.casing.fields"] = "Camel",
        });
        Assert.Equal("notification_types", naming.ResolveTable(Entity));
        Assert.Equal("channel_name", naming.ColumnName(Field));
    }

    [Fact]
    public void ThrowsOnUnknownCaseFormat()
    {
        var error = Assert.Throws<InvalidOperationException>(() =>
            DatasourceNaming.Create(new Dictionary<string, string> { ["datasource.casing.types"] = "screaming" }));
        Assert.Contains("datasource.casing.types must be one of", error.Message);
    }

    [Fact]
    public void TreatsOmittedAndSnakeStemsAsCased()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>());
        Assert.False(naming.IsVerbatim("user"));
        Assert.False(naming.IsVerbatim("email_address"));
    }

    [Fact]
    public void TreatsMixedCaseMappingsAsVerbatim()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>());
        Assert.True(naming.IsVerbatim("OldRvwsTbl"));
        Assert.True(naming.IsVerbatim("UsrProfiles"));
        Assert.True(naming.IsVerbatim("CntID"));
    }

    [Fact]
    public void ResolveTablePluralizesASnakeMapping()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>());
        Assert.Equal("users", naming.ResolveTable("users_base", "user"));
    }

    [Fact]
    public void ResolveTableKeepsSnakeMappingSingularWhenPluralizeIsOff()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.pluralize_datatable_names"] = "false",
        });
        Assert.Equal("user", naming.ResolveTable("users_base", "user"));
    }

    [Fact]
    public void ResolveTableKeepsNonSnakeMappingVerbatim()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.casing.types"] = "Pascal",
        });
        Assert.Equal("OldRvwsTbl", naming.ResolveTable("old_reviews", "OldRvwsTbl"));
        Assert.Equal("OldRvwsTbl", naming.PhysicalStem("OldRvwsTbl"));
    }

    [Fact]
    public void ResolveColumnAppliesFieldCasingAndKeepsVerbatimOverlays()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.casing.fields"] = "Camel",
        });
        Assert.Equal("emailAddress", naming.ResolveColumn("email", "email_address"));
        Assert.Equal("CntID", naming.ResolveColumn("key", "CntID"));
        Assert.Equal("firstName", naming.ResolveColumn("first_name"));
    }

    [Fact]
    public void PluralizesWhenFlagIsTrueOrEmpty()
    {
        Assert.Equal("users", DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.pluralize_datatable_names"] = "true",
        }).ResolveTable("user"));
        Assert.Equal("users", DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.pluralize_datatable_names"] = "",
        }).ResolveTable("user"));
    }

    [Fact]
    public void HandlesIrregularAndAlreadyPluralNames()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>());
        Assert.Equal("people", naming.ResolveTable("person"));
        Assert.Equal("categories", naming.ResolveTable("category"));
        Assert.Equal("users", naming.ResolveTable("users"));
        Assert.Equal("", naming.ResolveTable(""));
        Assert.Equal("backend_types", naming.PhysicalStem("backend_type"));
        Assert.Equal("task_steps", naming.PhysicalStem("task_step"));
        Assert.Equal("local_settings", naming.PhysicalStem("local_setting"));
        Assert.Equal("men", naming.PhysicalStem("man"));
        Assert.Equal("children", naming.PhysicalStem("child"));
        Assert.Equal("mice", naming.PhysicalStem("mouse"));
        Assert.Equal("candies", naming.PhysicalStem("candy"));
        Assert.Equal("keys", naming.PhysicalStem("key"));
        Assert.Equal("analytics", naming.PhysicalStem("analytics"));
        Assert.Equal("news", naming.PhysicalStem("news"));
        Assert.Equal("series", naming.PhysicalStem("series"));
        Assert.Equal("leaves", naming.PhysicalStem("leaf"));
        Assert.Equal("knives", naming.PhysicalStem("knife"));
        Assert.Equal("", naming.PhysicalStem(""));
    }

    [Fact]
    public void LeavesStemUnchangedWhenPluralizeIsOff()
    {
        var naming = DatasourceNaming.Create(new Dictionary<string, string>
        {
            ["datasource.pluralize_datatable_names"] = "false",
        });
        Assert.Equal("backend", naming.PhysicalStem("backend"));
        Assert.Equal("backend_type", naming.PhysicalStem("backend_type"));
        Assert.Equal("contact", naming.ResolveTable("contact"));
    }
}
