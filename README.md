# dsh-migration-guard

Zero-token, zero-dependency SQL and Alembic zero-downtime migration auditor + Expand-Contract SQL rewriter for **DeepSeek Harness (`dsh`)**.

## Rules & Rewriter / 审计规则与改写

1. `NON_CONCURRENT_INDEX_LOCK` (`CRITICAL`): Catches missing `CONCURRENTLY` or `CONCURRENTLY` inside `BEGIN/COMMIT`.
2. `NOT_NULL_WITHOUT_SAFE_DEFAULT` (`CRITICAL`): Catches `ADD COLUMN ... NOT NULL` without `DEFAULT`.
3. `FULL_TABLE_REWRITE_ALTER_TYPE` (`HIGH`): Flags `ALTER COLUMN ... TYPE` / `MODIFY COLUMN`.
4. `LOCKING_FOREIGN_KEY_OR_CHECK` (`HIGH`): Flags FKs/CHECKs missing `NOT VALID`.
5. `ROLLING_DEPLOY_DROP_OR_RENAME` (`HIGH`): Guards `DROP COLUMN`/`DROP TABLE`/`RENAME` in rolling deploys.
6. `UNBOUNDED_BACKFILL_UPDATE` (`MEDIUM`): Flags full-table `UPDATE` without `WHERE`.
7. `MISSING_LOCK_TIMEOUT_GUARD` (`MEDIUM`): Requires `SET lock_timeout` before DDL.

```bash
npm run check
```
