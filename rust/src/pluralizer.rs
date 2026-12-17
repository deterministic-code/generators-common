use regex::Regex;
use std::sync::OnceLock;

const UNCOUNTABLE: &[&str] = &[
    "analytics",
    "news",
    "series",
    "sheep",
    "fish",
    "species",
    "deer",
];
const IRREGULAR: &[(&str, &str)] = &[
    ("person", "people"),
    ("child", "children"),
    ("man", "men"),
    ("woman", "women"),
    ("mouse", "mice"),
    ("leaf", "leaves"),
    ("knife", "knives"),
    ("goose", "geese"),
    ("tooth", "teeth"),
    ("foot", "feet"),
    ("ox", "oxen"),
];

pub struct Pluralizer;

impl Pluralizer {
    pub fn singular(&self, name: &str) -> String {
        last_token(name, word_singular)
    }

    pub fn plural(&self, name: &str) -> String {
        last_token(name, word_plural)
    }
}

fn last_token(name: &str, convert: fn(&str) -> String) -> String {
    if name.is_empty() {
        return String::new();
    }
    static LAST: OnceLock<Regex> = OnceLock::new();
    let last = LAST.get_or_init(|| Regex::new("[^_]+$").expect("last"));
    last.replace(name, |caps: &regex::Captures| convert(&caps[0]))
        .into_owned()
}

fn word_plural(word: &str) -> String {
    let lower = word.to_ascii_lowercase();
    if UNCOUNTABLE.contains(&lower.as_str()) || irregular_singular(&lower).is_some() {
        return word.to_string();
    }
    if let Some(plural) = irregular_plural(&lower) {
        return restore(word, plural);
    }
    if consonant_y(&lower) {
        return restore(word, &format!("{}ies", &lower[..lower.len() - 1]));
    }
    if lower.ends_with('s') {
        return word.to_string();
    }
    restore(word, &format!("{lower}s"))
}

fn word_singular(word: &str) -> String {
    let lower = word.to_ascii_lowercase();
    if UNCOUNTABLE.contains(&lower.as_str()) || irregular_plural(&lower).is_some() {
        return word.to_string();
    }
    if let Some(singular) = irregular_singular(&lower) {
        return restore(word, singular);
    }
    if yies(&lower) {
        return restore(word, &format!("{}y", &lower[..lower.len() - 3]));
    }
    if lower.ends_with('s') {
        return restore(word, &lower[..lower.len() - 1]);
    }
    word.to_string()
}

fn irregular_plural(word: &str) -> Option<&'static str> {
    IRREGULAR
        .iter()
        .find(|(singular, _)| *singular == word)
        .map(|(_, plural)| *plural)
}

fn irregular_singular(word: &str) -> Option<&'static str> {
    IRREGULAR
        .iter()
        .find(|(_, plural)| *plural == word)
        .map(|(singular, _)| *singular)
}

fn yies(word: &str) -> bool {
    word.len() >= 4 && word.ends_with("ies") && consonant(word.as_bytes()[word.len() - 4] as char)
}

fn consonant_y(word: &str) -> bool {
    word.len() >= 2 && word.ends_with('y') && consonant(word.as_bytes()[word.len() - 2] as char)
}

fn consonant(c: char) -> bool {
    c.is_ascii_alphabetic() && !"aeiou".contains(c)
}

fn restore(original: &str, result: &str) -> String {
    match original.chars().next() {
        Some(first) if first.is_uppercase() => {
            let mut chars = result.chars();
            chars.next().unwrap().to_uppercase().collect::<String>() + chars.as_str()
        }
        _ => result.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn last_token_pluralize() {
        let pluralizer = Pluralizer;
        assert_eq!(pluralizer.singular("categories"), "category");
        assert_eq!(pluralizer.singular("users"), "user");
        assert_eq!(pluralizer.singular("address_type"), "address_type");
        assert_eq!(pluralizer.singular("contacts_base"), "contacts_base");
        assert_eq!(pluralizer.plural("category"), "categories");
        assert_eq!(pluralizer.plural("user"), "users");
        assert_eq!(pluralizer.plural("address_type"), "address_types");
        assert_eq!(
            pluralizer.plural(&pluralizer.singular("categories")),
            "categories"
        );
        assert_eq!(pluralizer.plural(""), "");
        assert_eq!(pluralizer.singular(""), "");
        assert_eq!(pluralizer.plural("Person"), "People");
        assert_eq!(pluralizer.singular("People"), "Person");
        assert_eq!(pluralizer.plural("Woman"), "Women");
        assert_eq!(pluralizer.plural("Goose"), "Geese");
        assert_eq!(pluralizer.plural("Tooth"), "Teeth");
        assert_eq!(pluralizer.plural("Foot"), "Feet");
        assert_eq!(pluralizer.plural("Ox"), "Oxen");
        assert_eq!(pluralizer.plural("Sheep"), "Sheep");
        assert_eq!(pluralizer.plural("Fish"), "Fish");
        assert_eq!(pluralizer.plural("Species"), "Species");
        assert_eq!(pluralizer.plural("Deer"), "Deer");
        assert_eq!(pluralizer.singular("Woman"), "Woman");
        assert_eq!(pluralizer.singular("Goose"), "Goose");
    }
}
