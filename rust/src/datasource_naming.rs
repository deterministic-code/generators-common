use crate::casing_strategy::{create_casing_strategy, CasingStrategy};
use crate::pluralizer::Pluralizer;
use regex::Regex;
use std::collections::HashMap;
use std::sync::OnceLock;

#[derive(Clone, Debug)]
pub struct DatasourceNaming {
    casing: CasingStrategy,
    pluralize_names: bool,
}

impl DatasourceNaming {
    pub fn is_verbatim(&self, mapping: &str) -> bool {
        static SNAKE: OnceLock<Regex> = OnceLock::new();
        !SNAKE
            .get_or_init(|| Regex::new(r"^[a-z_][a-z0-9_]*$").expect("snake"))
            .is_match(mapping)
    }

    pub fn physical_stem(&self, name: &str) -> String {
        if self.is_verbatim(name) {
            name.into()
        } else if self.pluralize_names {
            Pluralizer.plural(name)
        } else {
            name.into()
        }
    }

    pub fn table_name(&self, stem: &str) -> String {
        self.casing.convert_types(stem)
    }

    pub fn column_name(&self, stem: &str) -> String {
        self.casing.convert_fields(stem)
    }

    pub fn resolve_table(&self, logical: &str, mapping: Option<&str>) -> String {
        self.resolve(|stem| self.table_name(&self.physical_stem(stem)), logical, mapping)
    }

    pub fn resolve_column(&self, logical: &str, mapping: Option<&str>) -> String {
        self.resolve(|stem| self.column_name(stem), logical, mapping)
    }

    fn resolve(&self, convert: impl Fn(&str) -> String, logical: &str, mapping: Option<&str>) -> String {
        let stem = mapping.unwrap_or(logical);
        if self.is_verbatim(stem) {
            stem.into()
        } else {
            convert(stem)
        }
    }
}

pub fn create_datasource_naming(
    settings: &HashMap<String, String>,
) -> Result<DatasourceNaming, String> {
    Ok(DatasourceNaming {
        casing: create_casing_strategy("sql", settings, Some("datasource.casing"))?,
        pluralize_names: settings
            .get("datasource.pluralize_datatable_names")
            .map(String::as_str)
            != Some("false"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    #[test]
    fn sql_defaults() {
        let naming = create_datasource_naming(&HashMap::new()).unwrap();
        assert_eq!(naming.resolve_table("notification_type", None), "notification_types");
        assert_eq!(naming.resolve_table("user", None), "users");
        assert_eq!(naming.column_name("channel_name"), "channel_name");
        assert_eq!(naming.resolve_column("channel_name", None), "channel_name");
        assert_eq!(naming.physical_stem("notification_type"), "notification_types");
        assert_eq!(naming.table_name("notification_types"), "notification_types");
    }

    #[test]
    fn types_matrix() {
        let cases = [
            ("Camel", "on", "notificationTypes", "users"),
            ("Pascal", "on", "NotificationTypes", "Users"),
            ("Snake", "on", "notification_types", "users"),
            ("Kebab", "on", "notification-types", "users"),
            ("Camel", "off", "notificationType", "user"),
            ("Pascal", "off", "NotificationType", "User"),
            ("Snake", "off", "notification_type", "user"),
            ("Kebab", "off", "notification-type", "user"),
        ];
        for (format, pluralize, table, user_table) in cases {
            let mut pairs = vec![("datasource.casing.types", format)];
            if pluralize == "off" {
                pairs.push(("datasource.pluralize_datatable_names", "false"));
            }
            let naming = create_datasource_naming(&settings(&pairs)).unwrap();
            assert_eq!(naming.resolve_table("notification_type", None), table);
            assert_eq!(naming.resolve_table("user", None), user_table);
            assert_eq!(naming.column_name("channel_name"), "channel_name");
        }
    }

    #[test]
    fn fields_matrix() {
        let cases = [
            ("Camel", "channelName", "roleId"),
            ("Pascal", "ChannelName", "RoleId"),
            ("Snake", "channel_name", "role_id"),
            ("Kebab", "channel-name", "role-id"),
        ];
        for (format, channel, role) in cases {
            let naming =
                create_datasource_naming(&settings(&[("datasource.casing.fields", format)])).unwrap();
            assert_eq!(naming.column_name("channel_name"), channel);
            assert_eq!(naming.resolve_column("channel_name", None), channel);
            assert_eq!(naming.column_name("role_id"), role);
            assert_eq!(naming.resolve_table("notification_type", None), "notification_types");
        }
    }

    #[test]
    fn overrides_and_verbatim() {
        let omitted = create_datasource_naming(&HashMap::new()).unwrap();
        let explicit = create_datasource_naming(&settings(&[
            ("datasource.casing.types", "auto"),
            ("datasource.casing.fields", "AUTO"),
        ]))
        .unwrap();
        assert_eq!(
            omitted.resolve_table("notification_type", None),
            explicit.resolve_table("notification_type", None)
        );
        assert_eq!(omitted.column_name("channel_name"), explicit.column_name("channel_name"));

        let ignored = create_datasource_naming(&settings(&[
            ("languages.sql.casing.types", "Pascal"),
            ("languages.sql.casing.fields", "Camel"),
        ]))
        .unwrap();
        assert_eq!(ignored.resolve_table("notification_type", None), "notification_types");
        assert_eq!(ignored.column_name("channel_name"), "channel_name");

        let err = create_datasource_naming(&settings(&[("datasource.casing.types", "screaming")]))
            .unwrap_err();
        assert!(err.contains("datasource.casing.types must be one of"));

        assert!(!omitted.is_verbatim("user"));
        assert!(!omitted.is_verbatim("email_address"));
        assert!(omitted.is_verbatim("OldRvwsTbl"));
        assert!(omitted.is_verbatim("UsrProfiles"));
        assert!(omitted.is_verbatim("CntID"));
        assert_eq!(omitted.resolve_table("users_base", Some("user")), "users");

        let off = create_datasource_naming(&settings(&[("datasource.pluralize_datatable_names", "false")]))
            .unwrap();
        assert_eq!(off.resolve_table("users_base", Some("user")), "user");
        assert_eq!(off.physical_stem("backend"), "backend");
        assert_eq!(off.physical_stem("backend_type"), "backend_type");
        assert_eq!(off.resolve_table("contact", None), "contact");

        let pascal = create_datasource_naming(&settings(&[("datasource.casing.types", "Pascal")])).unwrap();
        assert_eq!(
            pascal.resolve_table("old_reviews", Some("OldRvwsTbl")),
            "OldRvwsTbl"
        );
        assert_eq!(pascal.physical_stem("OldRvwsTbl"), "OldRvwsTbl");

        let camel = create_datasource_naming(&settings(&[("datasource.casing.fields", "Camel")])).unwrap();
        assert_eq!(camel.resolve_column("email", Some("email_address")), "emailAddress");
        assert_eq!(camel.resolve_column("key", Some("CntID")), "CntID");
        assert_eq!(camel.resolve_column("first_name", None), "firstName");

        assert_eq!(
            create_datasource_naming(&settings(&[("datasource.pluralize_datatable_names", "true")]))
                .unwrap()
                .resolve_table("user", None),
            "users"
        );
        assert_eq!(
            create_datasource_naming(&settings(&[("datasource.pluralize_datatable_names", "")]))
                .unwrap()
                .resolve_table("user", None),
            "users"
        );
    }

    #[test]
    fn irregular_stems() {
        let naming = create_datasource_naming(&HashMap::new()).unwrap();
        assert_eq!(naming.resolve_table("person", None), "people");
        assert_eq!(naming.resolve_table("category", None), "categories");
        assert_eq!(naming.resolve_table("users", None), "users");
        assert_eq!(naming.resolve_table("", None), "");
        assert_eq!(naming.physical_stem("backend_type"), "backend_types");
        assert_eq!(naming.physical_stem("task_step"), "task_steps");
        assert_eq!(naming.physical_stem("local_setting"), "local_settings");
        assert_eq!(naming.physical_stem("man"), "men");
        assert_eq!(naming.physical_stem("child"), "children");
        assert_eq!(naming.physical_stem("mouse"), "mice");
        assert_eq!(naming.physical_stem("candy"), "candies");
        assert_eq!(naming.physical_stem("key"), "keys");
        assert_eq!(naming.physical_stem("analytics"), "analytics");
        assert_eq!(naming.physical_stem("news"), "news");
        assert_eq!(naming.physical_stem("series"), "series");
        assert_eq!(naming.physical_stem("leaf"), "leaves");
        assert_eq!(naming.physical_stem("knife"), "knives");
        assert_eq!(naming.physical_stem(""), "");
    }
}
