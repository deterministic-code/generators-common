use regex::Regex;
use std::collections::HashMap;
use std::sync::OnceLock;

#[derive(Clone, Debug)]
pub struct CasingStrategy {
    file_names: String,
    types: String,
    fields: String,
    directories: String,
}

impl CasingStrategy {
    pub fn convert_file_name(&self, text: &str) -> String {
        to_case(text, &self.file_names)
    }

    pub fn convert_types(&self, text: &str) -> String {
        to_case(text, &self.types)
    }

    pub fn convert_fields(&self, text: &str) -> String {
        to_case(text, &self.fields)
    }

    pub fn convert_directories(&self, text: &str) -> String {
        to_case(text, &self.directories)
    }
}

pub fn create_casing_strategy(
    language: &str,
    settings: &HashMap<String, String>,
    prefix: Option<&str>,
) -> Result<CasingStrategy, String> {
    let lang = resolve_language(language)?;
    let defaults = language_defaults(lang);
    let key = prefix.map(str::to_string).unwrap_or_else(|| format!("languages.{lang}.casing"));
    Ok(CasingStrategy {
        file_names: leaf(
            parse(get(settings, &format!("{key}.file_names")), &format!("{key}.file_names"))?,
            defaults.0,
        ),
        types: leaf(
            parse(get(settings, &format!("{key}.types")), &format!("{key}.types"))?,
            defaults.1,
        ),
        fields: leaf(
            parse(get(settings, &format!("{key}.fields")), &format!("{key}.fields"))?,
            defaults.2,
        ),
        directories: leaf(
            parse(get(settings, &format!("{key}.directories")), &format!("{key}.directories"))?,
            defaults.3,
        ),
    })
}

fn language_defaults(lang: &str) -> (&'static str, &'static str, &'static str, &'static str) {
    match lang {
        "typescript" => ("Camel", "Pascal", "Snake", "Camel"),
        "javascript" => ("Camel", "Pascal", "Camel", "Camel"),
        "csharp" => ("Pascal", "Pascal", "Pascal", "Pascal"),
        "java" => ("Camel", "Pascal", "Camel", "Camel"),
        "python" => ("Camel", "Pascal", "Snake", "Camel"),
        "rust" => ("Camel", "Pascal", "Snake", "Camel"),
        "sql" => ("Snake", "Snake", "Snake", "Snake"),
        "openapi" => ("Kebab", "Pascal", "Camel", "Kebab"),
        _ => unreachable!(),
    }
}

fn resolve_language(language: &str) -> Result<&'static str, String> {
    let key = language.to_ascii_lowercase().replace([' ', '_'], "");
    let aliases: HashMap<&str, &str> = [
        ("ts", "typescript"),
        ("typescript", "typescript"),
        ("js", "javascript"),
        ("javascript", "javascript"),
        ("py", "python"),
        ("python", "python"),
        ("cs", "csharp"),
        ("csharp", "csharp"),
        ("c#", "csharp"),
        ("java", "java"),
        ("rs", "rust"),
        ("rust", "rust"),
        ("sql", "sql"),
        ("openapi", "openapi"),
    ]
    .into_iter()
    .collect();
    aliases
        .get(key.as_str())
        .or_else(|| aliases.get(language.to_ascii_lowercase().as_str()))
        .copied()
        .ok_or_else(|| {
            format!(
                "createCasingStrategy: unknown language \"{language}\". Valid: typescript, javascript, csharp, java, python, rust, sql, openapi."
            )
        })
}

fn leaf(override_format: String, fallback: &str) -> String {
    if override_format == "Auto" {
        fallback.into()
    } else {
        override_format
    }
}

fn parse(raw: Option<&str>, path: &str) -> Result<String, String> {
    let Some(raw) = raw.filter(|s| !s.is_empty()) else {
        return Ok("Auto".into());
    };
    let map: HashMap<&str, &str> = [
        ("camel", "Camel"),
        ("pascal", "Pascal"),
        ("snake", "Snake"),
        ("kebab", "Kebab"),
        ("auto", "Auto"),
    ]
    .into_iter()
    .collect();
    map.get(raw.to_ascii_lowercase().as_str())
        .map(|s| (*s).to_string())
        .ok_or_else(|| {
            format!("{path} must be one of [Camel, Pascal, Snake, Kebab, Auto] (got \"{raw}\").")
        })
}

fn get<'a>(settings: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    settings.get(key).map(String::as_str)
}

fn to_case(name: &str, format: &str) -> String {
    let words = words(name);
    if words.is_empty() {
        return name.into();
    }
    match format {
        "Camel" => words
            .iter()
            .enumerate()
            .map(|(i, w)| if i == 0 { w.clone() } else { cap(w) })
            .collect(),
        "Pascal" => words.iter().map(|w| cap(w)).collect(),
        "Snake" => words.join("_"),
        _ => words.join("-"),
    }
}

fn words(name: &str) -> Vec<String> {
    static A: OnceLock<Regex> = OnceLock::new();
    static B: OnceLock<Regex> = OnceLock::new();
    static C: OnceLock<Regex> = OnceLock::new();
    let a = A.get_or_init(|| Regex::new(r"([a-z0-9])([A-Z])").expect("a"));
    let b = B.get_or_init(|| Regex::new(r"([A-Z]+)([A-Z][a-z])").expect("b"));
    let c = C.get_or_init(|| Regex::new(r"[_\-.]+").expect("c"));
    let first = a.replace_all(name, "$1 $2");
    let second = b.replace_all(&first, "$1 $2");
    let stepped = c.replace_all(&second, " ");
    stepped
        .trim()
        .split_whitespace()
        .map(|w| w.to_ascii_lowercase())
        .collect()
}

fn cap(word: &str) -> String {
    let mut chars = word.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn convert(casing: &CasingStrategy, leaf: &str, text: &str) -> String {
        match leaf {
            "file_names" => casing.convert_file_name(text),
            "types" => casing.convert_types(text),
            "fields" => casing.convert_fields(text),
            "directories" => casing.convert_directories(text),
            _ => panic!("{leaf}"),
        }
    }

    fn settings(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    #[test]
    fn conversion_matrix() {
        let expected: HashMap<&str, HashMap<&str, &str>> = [
            (
                "notification_type",
                HashMap::from([
                    ("Camel", "notificationType"),
                    ("Pascal", "NotificationType"),
                    ("Snake", "notification_type"),
                    ("Kebab", "notification-type"),
                ]),
            ),
            (
                "notification-type",
                HashMap::from([
                    ("Camel", "notificationType"),
                    ("Pascal", "NotificationType"),
                    ("Snake", "notification_type"),
                    ("Kebab", "notification-type"),
                ]),
            ),
            (
                "notificationType",
                HashMap::from([
                    ("Camel", "notificationType"),
                    ("Pascal", "NotificationType"),
                    ("Snake", "notification_type"),
                    ("Kebab", "notification-type"),
                ]),
            ),
            (
                "NotificationType",
                HashMap::from([
                    ("Camel", "notificationType"),
                    ("Pascal", "NotificationType"),
                    ("Snake", "notification_type"),
                    ("Kebab", "notification-type"),
                ]),
            ),
            (
                "role_id",
                HashMap::from([
                    ("Camel", "roleId"),
                    ("Pascal", "RoleId"),
                    ("Snake", "role_id"),
                    ("Kebab", "role-id"),
                ]),
            ),
            (
                "xml_http_request",
                HashMap::from([
                    ("Camel", "xmlHttpRequest"),
                    ("Pascal", "XmlHttpRequest"),
                    ("Snake", "xml_http_request"),
                    ("Kebab", "xml-http-request"),
                ]),
            ),
            (
                "HTTPResponse",
                HashMap::from([
                    ("Camel", "httpResponse"),
                    ("Pascal", "HttpResponse"),
                    ("Snake", "http_response"),
                    ("Kebab", "http-response"),
                ]),
            ),
            (
                "user",
                HashMap::from([
                    ("Camel", "user"),
                    ("Pascal", "User"),
                    ("Snake", "user"),
                    ("Kebab", "user"),
                ]),
            ),
            (
                "a",
                HashMap::from([
                    ("Camel", "a"),
                    ("Pascal", "A"),
                    ("Snake", "a"),
                    ("Kebab", "a"),
                ]),
            ),
        ]
        .into_iter()
        .collect();
        for (input, formats) in expected {
            for format in ["Camel", "Pascal", "Snake", "Kebab"] {
                for leaf in ["file_names", "types", "fields", "directories"] {
                    let casing = create_casing_strategy(
                        "typescript",
                        &settings(&[(
                            &format!("languages.typescript.casing.{leaf}"),
                            format,
                        )]),
                        None,
                    )
                    .unwrap();
                    assert_eq!(convert(&casing, leaf, input), formats[format]);
                }
            }
        }
    }

    #[test]
    fn empty_and_space_unchanged() {
        for format in ["Camel", "Pascal", "Snake", "Kebab"] {
            for leaf in ["file_names", "types", "fields", "directories"] {
                let casing = create_casing_strategy(
                    "typescript",
                    &settings(&[(
                        &format!("languages.typescript.casing.{leaf}"),
                        format,
                    )]),
                    None,
                )
                .unwrap();
                assert_eq!(convert(&casing, leaf, ""), "");
                assert_eq!(convert(&casing, leaf, " "), " ");
            }
        }
    }

    #[test]
    fn language_defaults() {
        let samples = [
            ("typescript", "notificationType", "NotificationType", "notification_type", "notificationType"),
            ("javascript", "notificationType", "NotificationType", "notificationType", "notificationType"),
            ("csharp", "NotificationType", "NotificationType", "NotificationType", "NotificationType"),
            ("java", "notificationType", "NotificationType", "notificationType", "notificationType"),
            ("python", "notificationType", "NotificationType", "notification_type", "notificationType"),
            ("rust", "notificationType", "NotificationType", "notification_type", "notificationType"),
            ("sql", "notification_type", "notification_type", "notification_type", "notification_type"),
            ("openapi", "notification-type", "NotificationType", "notificationType", "notification-type"),
        ];
        for (language, file, types, fields, directories) in samples {
            let casing = create_casing_strategy(language, &HashMap::new(), None).unwrap();
            assert_eq!(casing.convert_file_name("notification_type"), file);
            assert_eq!(casing.convert_types("notification_type"), types);
            assert_eq!(casing.convert_fields("notification_type"), fields);
            assert_eq!(casing.convert_directories("notification_type"), directories);
        }
    }

    #[test]
    fn auto_and_empty_match_omitted() {
        let omitted = create_casing_strategy("typescript", &HashMap::new(), None).unwrap();
        let explicit = create_casing_strategy(
            "typescript",
            &settings(&[
                ("languages.typescript.casing.file_names", "Auto"),
                ("languages.typescript.casing.types", "auto"),
                ("languages.typescript.casing.fields", "AUTO"),
                ("languages.typescript.casing.directories", "Auto"),
            ]),
            None,
        )
        .unwrap();
        let blank = create_casing_strategy(
            "typescript",
            &settings(&[
                ("languages.typescript.casing.file_names", ""),
                ("languages.typescript.casing.types", ""),
                ("languages.typescript.casing.fields", ""),
                ("languages.typescript.casing.directories", ""),
            ]),
            None,
        )
        .unwrap();
        assert_eq!(
            omitted.convert_file_name("project_setting"),
            explicit.convert_file_name("project_setting")
        );
        assert_eq!(
            omitted.convert_types("project_setting"),
            explicit.convert_types("project_setting")
        );
        assert_eq!(
            omitted.convert_fields("project_setting"),
            explicit.convert_fields("project_setting")
        );
        assert_eq!(
            omitted.convert_directories("project_setting"),
            explicit.convert_directories("project_setting")
        );
        assert_eq!(omitted.convert_file_name("role_id"), blank.convert_file_name("role_id"));
        assert_eq!(omitted.convert_types("role_id"), blank.convert_types("role_id"));
        assert_eq!(omitted.convert_fields("role_id"), blank.convert_fields("role_id"));
        assert_eq!(
            omitted.convert_directories("role_id"),
            blank.convert_directories("role_id")
        );
    }

    #[test]
    fn aliases() {
        assert_eq!(
            create_casing_strategy("ts", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            create_casing_strategy("typescript", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id")
        );
        assert_eq!(
            create_casing_strategy("TypeScript", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            create_casing_strategy("typescript", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id")
        );
        assert_eq!(
            create_casing_strategy("js", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            create_casing_strategy("javascript", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id")
        );
        assert_eq!(
            create_casing_strategy("py", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            create_casing_strategy("python", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id")
        );
        assert_eq!(
            create_casing_strategy("C#", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            "RoleId"
        );
        assert_eq!(
            create_casing_strategy("cs", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            "RoleId"
        );
        assert_eq!(
            create_casing_strategy("c_sharp", &HashMap::new(), None)
                .unwrap()
                .convert_fields("role_id"),
            "RoleId"
        );
        assert_eq!(
            create_casing_strategy("rs", &HashMap::new(), None)
                .unwrap()
                .convert_file_name("user_service"),
            "userService"
        );
    }

    #[test]
    fn overrides_and_errors() {
        let casing = create_casing_strategy(
            "typescript",
            &settings(&[
                ("languages.typescript.casing.file_names", "Pascal"),
                ("languages.typescript.casing.fields", "Camel"),
            ]),
            None,
        )
        .unwrap();
        assert_eq!(casing.convert_file_name("notification_type"), "NotificationType");
        assert_eq!(casing.convert_types("notification_type"), "NotificationType");
        assert_eq!(casing.convert_fields("notification_type"), "notificationType");
        assert_eq!(casing.convert_directories("notification_type"), "notificationType");

        let rust = create_casing_strategy(
            "rust",
            &settings(&[
                ("languages.rust.casing.file_names", "Snake"),
                ("languages.rust.casing.types", "Kebab"),
                ("languages.rust.casing.fields", "Pascal"),
                ("languages.rust.casing.directories", "Camel"),
            ]),
            None,
        )
        .unwrap();
        assert_eq!(rust.convert_file_name("NotificationType"), "notification_type");
        assert_eq!(rust.convert_types("notification_type"), "notification-type");
        assert_eq!(rust.convert_fields("notification_type"), "NotificationType");
        assert_eq!(rust.convert_directories("notification_type"), "notificationType");

        let dotted = create_casing_strategy(
            "typescript",
            &settings(&[
                ("languages.typescript.casing.file_names", "Kebab"),
                ("languages.typescript.casing.types", "Snake"),
                ("languages.typescript.casing.fields", "Pascal"),
                ("languages.typescript.casing.directories", "Pascal"),
            ]),
            None,
        )
        .unwrap();
        assert_eq!(dotted.convert_file_name("user_summary"), "user-summary");
        assert_eq!(dotted.convert_types("user_summary"), "user_summary");
        assert_eq!(dotted.convert_fields("user_summary"), "UserSummary");
        assert_eq!(dotted.convert_directories("user_summary"), "UserSummary");

        let err = create_casing_strategy("cobol", &HashMap::new(), None).unwrap_err();
        assert!(err.contains("unknown language \"cobol\""));
        for leaf in ["file_names", "types", "fields", "directories"] {
            let err = create_casing_strategy(
                "typescript",
                &settings(&[(
                    &format!("languages.typescript.casing.{leaf}"),
                    "screaming",
                )]),
                None,
            )
            .unwrap_err();
            assert!(err.contains(&format!("{leaf} must be one of")));
        }
    }

    #[test]
    fn custom_prefix() {
        let casing = create_casing_strategy(
            "sql",
            &settings(&[
                ("datasource.casing.types", "Pascal"),
                ("datasource.casing.fields", "Camel"),
            ]),
            Some("datasource.casing"),
        )
        .unwrap();
        assert_eq!(casing.convert_types("notification_type"), "NotificationType");
        assert_eq!(casing.convert_fields("channel_name"), "channelName");
        assert_eq!(casing.convert_file_name("notification_type"), "notification_type");
        assert_eq!(
            casing.convert_directories("notification_type"),
            "notification_type"
        );
        let err = create_casing_strategy(
            "sql",
            &settings(&[("datasource.casing.types", "screaming")]),
            Some("datasource.casing"),
        )
        .unwrap_err();
        assert!(err.contains("datasource.casing.types must be one of"));
        let kebab = create_casing_strategy(
            "sql",
            &settings(&[
                ("languages.sql.casing.types", "Pascal"),
                ("datasource.casing.types", "Kebab"),
            ]),
            Some("datasource.casing"),
        )
        .unwrap();
        assert_eq!(kebab.convert_types("notification_type"), "notification-type");
    }
}
