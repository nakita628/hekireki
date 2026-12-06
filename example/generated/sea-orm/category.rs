use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

/// Self-relation (adjacency-list tree) with a composite unique.
#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[sea_orm(table_name = "Category")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    #[sea_orm(column_type = "Text")]
    pub name: String,
    pub parent_id: Option<i32>,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(
        belongs_to = "super::category::Entity",
        from = "Column::ParentId",
        to = "super::category::Column::Id",
        on_update = "Cascade",
        on_delete = "SetNull",
        fk_name = "Category_parent_id_fkey"
    )]
    Parent,
    #[sea_orm(
        has_many = "super::category::Entity",
        from = "Column::Id",
        to = "super::category::Column::ParentId"
    )]
    Children,
}

impl Related<super::category::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::Parent.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
