use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

/// One-to-one relation with native @db.* types, literal defaults,
/// and optional scalars of every flavour. ConfigDict passthrough: the
/// Pydantic model rejects unknown keys (extra='forbid').
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[sea_orm(table_name = "Profile")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    #[sea_orm(column_type = "Text")]
    pub id: String,
    #[sea_orm(unique)]
    #[sea_orm(column_type = "Text")]
    pub user_id: String,
    #[sea_orm(column_type = "Text")]
    pub bio: Option<String>,
    #[sea_orm(column_type = "String(StringLen::N(64))", default_value = "anonymous")]
    pub nickname: String,
    pub age: Option<i16>,
    #[sea_orm(column_type = "Decimal(Some((10, 2)))", default_value = 0)]
    pub balance: Decimal,
    #[sea_orm(default_value = false)]
    pub verified: bool,
    #[sea_orm(column_type = "JsonBinary")]
    pub meta: Option<Json>,
    pub avatar: Option<Vec<u8>>,
    #[sea_orm(column_type = "TimestampWithTimeZone")]
    pub last_seen: Option<DateTimeWithTimeZone>,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(
        belongs_to = "super::user::Entity",
        from = "Column::UserId",
        to = "super::user::Column::Id",
        on_update = "Cascade",
        on_delete = "Cascade",
        fk_name = "Profile_user_id_fkey"
    )]
    User,
}

impl Related<super::user::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::User.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
