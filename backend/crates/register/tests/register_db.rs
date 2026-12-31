//! Register behaviour against a real PostgreSQL. Ignored by default because
//! it needs a database; run it with the compose stack's Postgres:
//!
//! ```sh
//! docker compose -f docker/compose.dev.yml up -d db
//! cd backend
//! TEST_DATABASE_URL=postgres://tagwise:tagwise@localhost:5453/tagwise_register \
//!   cargo test -p tagwise-register --test register_db -- --ignored --test-threads=1
//! ```
//!
//! Each test makes its own workspace, so the database can be reused.

use std::time::Duration;

use tagwise_register::domain::ScanResult;
use tagwise_register::repository::{
    AssetPatch, EditOutcome, RegisterRepository, StockFilter, StockPage,
};
use tagwise_shared::config::DatabaseConfig;
use tagwise_shared::database::{self, DbPool};
use uuid::Uuid;

static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

async fn pool() -> DbPool {
    let url =
        std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL (see the module docs)");
    let db = database::connect(&DatabaseConfig {
        url,
        read_replica_url: None,
        max_connections: 10,
        min_connections: 1,
        acquire_timeout: Duration::from_secs(5),
    })
    .await
    .expect("connect to the test database");
    MIGRATOR.run(db.write()).await.expect("apply migrations");
    db
}

/// A workspace with one site, one asset (version 1) and one stock line of 5.
async fn fixture(db: &DbPool, repo: &RegisterRepository) -> (Uuid, Uuid, Uuid, Uuid, Uuid) {
    let owner = Uuid::new_v4();
    let ws = repo
        .create_workspace("Test trust", "TT", owner)
        .await
        .unwrap();
    let site: Uuid = sqlx::query_scalar(
        "INSERT INTO sites (workspace_id, code, name, kind) VALUES ($1, 'HQ', 'Head office', 'office') RETURNING id",
    )
    .bind(ws.id)
    .fetch_one(db.write())
    .await
    .unwrap();
    let asset: Uuid = sqlx::query_scalar(
        "INSERT INTO assets (workspace_id, tag, name, category, site_id, updated_by) \
         VALUES ($1, 'TT-00001', 'Projector', 'Projector', $2, $3) RETURNING id",
    )
    .bind(ws.id)
    .bind(site)
    .bind(owner)
    .fetch_one(db.write())
    .await
    .unwrap();
    let line: Uuid = sqlx::query_scalar(
        "INSERT INTO stock_lines (workspace_id, site_id, sku, name, quantity, updated_by) \
         VALUES ($1, $2, 'PAP-A4', 'A4 paper', 5, $3) RETURNING id",
    )
    .bind(ws.id)
    .bind(site)
    .bind(owner)
    .fetch_one(db.write())
    .await
    .unwrap();
    (ws.id, owner, site, asset, line)
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn stock_never_goes_below_zero_under_concurrent_issues() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, _, _, line) = fixture(&db, &repo).await;
    // Ten people each try to issue 1 from a line of 5, at once.
    let tasks: Vec<_> = (0..10)
        .map(|i| {
            let repo = repo.clone();
            tokio::spawn(async move {
                repo.adjust_stock(ws, line, -1, "test", &format!("k{i}"), owner)
                    .await
            })
        })
        .collect();
    let mut ok = 0;
    for t in tasks {
        if t.await.unwrap().is_ok() {
            ok += 1;
        }
    }
    assert_eq!(ok, 5, "exactly the five on hand can be issued");
    let left = repo.stock(ws).await.unwrap()[0].quantity;
    assert_eq!(left, 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn a_retried_adjustment_applies_once() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, _, _, line) = fixture(&db, &repo).await;
    let first = repo
        .adjust_stock(ws, line, 3, "delivery", "same-key", owner)
        .await
        .unwrap();
    let again = repo
        .adjust_stock(ws, line, 3, "delivery", "same-key", owner)
        .await
        .unwrap();
    assert_eq!(first.quantity, 8);
    assert_eq!(again.quantity, 8, "the retry did not add another 3");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn a_stale_edit_is_a_conflict() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, _, asset, _) = fixture(&db, &repo).await;
    let patch = AssetPatch {
        notes: Some("first".into()),
        ..Default::default()
    };
    assert!(matches!(
        repo.update_asset(ws, asset, 1, &patch, owner)
            .await
            .unwrap(),
        EditOutcome::Saved(_)
    ));
    let stale = AssetPatch {
        notes: Some("second".into()),
        ..Default::default()
    };
    match repo
        .update_asset(ws, asset, 1, &stale, owner)
        .await
        .unwrap()
    {
        EditOutcome::Conflict(current) => assert_eq!(current.version, 2),
        EditOutcome::Saved(_) => panic!("a stale edit must not overwrite"),
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn another_workspace_cannot_see_the_asset() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (_, _, _, asset, _) = fixture(&db, &repo).await;
    let other = repo
        .create_workspace("Someone else", "SE", Uuid::new_v4())
        .await
        .unwrap();
    assert!(
        repo.asset(other.id, asset).await.is_err(),
        "not found from another workspace"
    );
    assert!(
        repo.role_in(other.id, Uuid::new_v4()).await.is_err(),
        "a stranger is not a member"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn count_scans_are_classified() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, site, _, _) = fixture(&db, &repo).await;
    let count = repo
        .start_count(ws, site, "Test count", owner)
        .await
        .unwrap();
    assert_eq!(
        repo.record_scan(ws, count.id, "TT-00001", None, owner)
            .await
            .unwrap(),
        ScanResult::Found
    );
    assert_eq!(
        repo.record_scan(ws, count.id, "tt-00001", None, owner)
            .await
            .unwrap(),
        ScanResult::Repeat
    );
    assert_eq!(
        repo.record_scan(ws, count.id, "NOPE-1", None, owner)
            .await
            .unwrap(),
        ScanResult::Unknown
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn concurrent_replays_leave_one_receipt_and_one_audit_entry() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, _, _, line) = fixture(&db, &repo).await;
    let issue = || repo.adjust_stock(ws, line, -5, "Counter", "retry", owner);
    let (a, b) = tokio::join!(issue(), issue());
    assert_eq!(a.unwrap().quantity, 0);
    assert_eq!(b.unwrap().quantity, 0);
    assert!(repo
        .adjust_stock(ws, line, 1, "Counter", "retry", owner)
        .await
        .is_err());
    assert_eq!(repo.activity(ws, None, 10).await.unwrap().len(), 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn counter_pages_are_scoped_and_exact_codes_sort_first() {
    use tagwise_register::repository::NewStock;
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, site, _, _) = fixture(&db, &repo).await;
    let other = repo.create_workspace("Other", "OT", owner).await.unwrap();
    let mut item = NewStock {
        site_id: site,
        name: "Paper".into(),
        sku: String::new(),
        unit: "pack".into(),
        barcode: None,
        batch: None,
        expires_on: None,
        reorder_at: 2,
    };
    for i in 0..30 {
        item.sku = format!("PAPER-{i}");
        repo.create_stock(ws, &item, owner).await.unwrap();
    }
    assert!(repo.create_stock(ws, &item, owner).await.is_err());
    assert!(repo.create_stock(other.id, &item, owner).await.is_err());
    assert!(repo
        .stock_page(
            other.id,
            site,
            StockPage {
                term: "",
                offset: 0,
                ..Default::default()
            }
        )
        .await
        .unwrap()
        .is_empty());
    let page = repo
        .stock_page(
            ws,
            site,
            StockPage {
                term: "paper",
                offset: 0,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(page.len(), 25);
    assert_eq!(
        repo.stock_page(
            ws,
            site,
            StockPage {
                term: "paper",
                offset: 25,
                ..Default::default()
            }
        )
        .await
        .unwrap()
        .len(),
        6
    );
    let hits = repo
        .stock_page(
            ws,
            site,
            StockPage {
                term: "paper-2",
                offset: 0,
                ..Default::default()
            },
        )
        .await
        .unwrap();
    assert_eq!(hits[0].sku, "PAPER-2");
    assert_eq!(hits.len(), 11);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn batch_filters_precede_paging_and_use_the_supplied_calendar_day() {
    use chrono::NaiveDate;
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, site, _, _) = fixture(&db, &repo).await;
    let today = NaiveDate::from_ymd_opt(2028, 2, 29).unwrap();
    sqlx::query("INSERT INTO stock_lines(workspace_id,site_id,sku,barcode,name,quantity,reorder_at,expires_on,updated_by)
        SELECT $1,$2,'LOT-'||i,'12345678',CASE WHEN i=0 THEN 'Z' ELSE 'A' END,
               CASE WHEN i=2 THEN 0 ELSE 5 END, CASE WHEN i=60 THEN 5 ELSE 1 END,
               CASE WHEN i=3 THEN NULL ELSE $3::date+i END,$4
        FROM generate_series(-1,61) i")
        .bind(ws).bind(site).bind(today).bind(owner).execute(db.write()).await.unwrap();
    let page = |filter, term, offset| {
        repo.stock_page(
            ws,
            site,
            StockPage {
                filter,
                term,
                today: Some(today),
                offset,
                ..Default::default()
            },
        )
    };
    let scan = page(StockFilter::All, "12345678", 0).await.unwrap();
    assert_eq!(scan.len(), 25);
    assert_eq!(scan[0].sku, "LOT-0");
    assert_eq!(scan[2].sku, "LOT-4");
    let low = page(StockFilter::Low, "", 0).await.unwrap();
    assert_eq!(low.len(), 2);
    let expired = page(StockFilter::Expired, "", 0).await.unwrap();
    assert_eq!(expired.len(), 1);
    assert_eq!(expired[0].sku, "LOT--1");
    let mut due = Vec::new();
    for offset in [0, 25, 50] {
        due.extend(page(StockFilter::Expiring, "", offset).await.unwrap());
    }
    assert_eq!(due.len(), 59);
    assert_eq!(due[0].sku, "LOT-0");
    assert_eq!(due.last().unwrap().sku, "LOT-60");
    assert!(due.iter().all(|l| l.quantity > 0 && l.expires_on.is_some()));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: see the module docs"]
async fn a_pending_line_and_its_history_belong_to_one_site() {
    let db = pool().await;
    let repo = RegisterRepository::new(db.clone());
    let (ws, owner, site, _, line) = fixture(&db, &repo).await;
    let store = repo.my_workspaces(owner).await.unwrap().pop().unwrap();
    assert_eq!(store.account_id, owner);
    assert_eq!(store.role, "owner");
    let other = repo
        .sites(ws)
        .await
        .unwrap()
        .into_iter()
        .find(|s| s.id != site)
        .unwrap()
        .id;
    let find = |site| {
        repo.stock_page(
            ws,
            site,
            StockPage {
                line_id: Some(line),
                ..Default::default()
            },
        )
    };
    assert!(find(other).await.unwrap().is_empty());
    repo.adjust_stock(ws, line, -5, "Issue", "k", owner)
        .await
        .unwrap();
    assert_eq!(find(site).await.unwrap()[0].quantity, 0);
    let actor = Uuid::new_v4();
    repo.adjust_stock(ws, line, 2, "Delivery", "j", actor)
        .await
        .unwrap();
    assert!(repo
        .adjust_stock(ws, line, -5, "Issue", "k", actor)
        .await
        .is_err());
    let latest = repo
        .adjust_stock(ws, line, -5, "Issue", "k", owner)
        .await
        .unwrap();
    assert_eq!(latest.quantity, 2);
    let item = tagwise_register::repository::NewStock {
        site_id: other,
        name: "A4 paper".into(),
        sku: "PAP-A4".into(),
        unit: "pack".into(),
        barcode: None,
        batch: Some("B123".into()),
        expires_on: None,
        reorder_at: 0,
    };
    repo.create_stock(ws, &item, owner).await.unwrap();
    let history = repo.activity(ws, Some(site), 1).await.unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].actor_id, actor);
    assert_eq!(repo.activity(ws, Some(site), 25).await.unwrap().len(), 2);
    let other_history = repo.activity(ws, Some(other), 25).await.unwrap();
    assert_eq!(other_history.len(), 1);
    assert!(other_history[0]
        .target_label
        .as_ref()
        .unwrap()
        .contains("B123"));
}
