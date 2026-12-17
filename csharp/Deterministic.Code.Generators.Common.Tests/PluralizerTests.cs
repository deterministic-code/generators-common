using Deterministic.Code.Generators.Common;

namespace Deterministic.Code.Generators.Common.Tests;

public class PluralizerTests
{
    [Fact]
    public void SingularizesAndPluralizesTheLastToken()
    {
        var pluralizer = new Pluralizer();
        Assert.Equal("category", pluralizer.Singular("categories"));
        Assert.Equal("user", pluralizer.Singular("users"));
        Assert.Equal("address_type", pluralizer.Singular("address_type"));
        Assert.Equal("contacts_base", pluralizer.Singular("contacts_base"));
        Assert.Equal("categories", pluralizer.Plural("category"));
        Assert.Equal("users", pluralizer.Plural("user"));
        Assert.Equal("address_types", pluralizer.Plural("address_type"));
        Assert.Equal("categories", pluralizer.Plural(pluralizer.Singular("categories")));
        Assert.Equal("", pluralizer.Plural(""));
        Assert.Equal("", pluralizer.Singular(""));
    }

    [Fact]
    public void RestoresLeadingCase()
    {
        var pluralizer = new Pluralizer();
        Assert.Equal("People", pluralizer.Plural("Person"));
        Assert.Equal("Person", pluralizer.Singular("People"));
        Assert.Equal("Women", pluralizer.Plural("Woman"));
        Assert.Equal("Geese", pluralizer.Plural("Goose"));
        Assert.Equal("Teeth", pluralizer.Plural("Tooth"));
        Assert.Equal("Feet", pluralizer.Plural("Foot"));
        Assert.Equal("Oxen", pluralizer.Plural("Ox"));
        Assert.Equal("Sheep", pluralizer.Plural("Sheep"));
        Assert.Equal("Fish", pluralizer.Plural("Fish"));
        Assert.Equal("Species", pluralizer.Plural("Species"));
        Assert.Equal("Deer", pluralizer.Plural("Deer"));
        Assert.Equal("Woman", pluralizer.Singular("Woman"));
        Assert.Equal("Goose", pluralizer.Singular("Goose"));
    }
}
