/**
 * Pending edits are stored as semantic operations, never as whole-table snapshots.
 * The visible data is always `replay(cloudSnapshot, ops)`. When another device
 * changes the cloud first we simply replay the same ops on top of the newer
 * snapshot, so nothing is lost and the user is never asked to pick a side.
 *
 * Every op is idempotent and addresses rows by a stable key (txn `ref`,
 * account/goal `created_at`, budget `category_id`) because the numeric ids are
 * local AUTOINCREMENTs and collide between phone and web.
 */
import type { FinupTables } from './api';
import { FINUP_TABLES } from './api';
import { num, type Row } from './model';

export type TxnDraft = {
  type: 'expense' | 'income' | 'transfer';
  amount: number;
  account_id: number | null;
  to_account_id: number | null;
  category_id: number | null;
  note: string | null;
  occurred_at: number;
};

export type TxnTarget = { id: number; ref: string | null };

export type Op =
  | { k: 'txn.add'; ref: string; at: number; draft: TxnDraft }
  | { k: 'txn.edit'; target: TxnTarget; draft: TxnDraft }
  | { k: 'txn.del'; target: TxnTarget }
  | { k: 'acct.add'; created_at: number; name: string; type: string; bank: string | null; last4: string | null; balance: number; color_index: number }
  | { k: 'acct.edit'; created_at: number; id: number; patch: { name?: string; archived?: number; color_index?: number } }
  | { k: 'acct.balance'; id: number; balance: number; at: number }
  | { k: 'budget.set'; category_id: number; amount: number }
  | { k: 'budget.del'; category_id: number }
  | { k: 'goal.add'; created_at: number; name: string; target: number; color_index: number }
  | { k: 'goal.del'; created_at: number };

export function emptyTables(): FinupTables {
  const t: FinupTables = {};
  for (const name of FINUP_TABLES) t[name] = [];
  return t;
}

/** Keep every known table present; leave unknown ones untouched. */
export function normalizeTables(input: unknown): FinupTables {
  const src = (input && typeof input === 'object' ? input : {}) as FinupTables;
  const out: FinupTables = { ...src };
  for (const name of FINUP_TABLES) out[name] = Array.isArray(src[name]) ? src[name] : [];
  return out;
}

const nextId = (list: Row[]) => list.reduce((m, r) => Math.max(m, num(r.id)), 0) + 1;

/* ----- balance bookkeeping: mirrors AppDatabase._apply in the Flutter app ----- */

function bumpAccount(t: FinupTables, id: unknown, delta: number) {
  if (id == null) return;
  const acc = t.accounts!.find((a) => num(a.id) === num(id));
  if (acc) acc.balance = num(acc.balance) + delta;
}

/** mode 0 = no balance change, 1 = full, 2 = receiving account only (transfers). */
function applyBalance(t: FinupTables, x: Row, sign: 1 | -1, mode: number) {
  if (mode === 0) return;
  const a = num(x.amount) * sign;
  switch (x.type) {
    case 'expense':
      if (mode === 1) bumpAccount(t, x.account_id, -a);
      break;
    case 'income':
      if (mode === 1) bumpAccount(t, x.account_id, a);
      break;
    case 'transfer':
      if (mode === 1) bumpAccount(t, x.account_id, -a);
      bumpAccount(t, x.to_account_id, a);
      break;
    case 'invest':
      if (mode === 1) {
        bumpAccount(t, x.account_id, -a);
        const g = x.goal_id == null ? null : t.goals!.find((r) => num(r.id) === num(x.goal_id));
        if (g) g.saved = Math.max(0, num(g.saved) + a);
      }
      break;
  }
}

const modeOf = (x: Row) => (x.affects_balance == null ? 1 : num(x.affects_balance, 1));

function findTxn(t: FinupTables, target: TxnTarget): Row | undefined {
  const list = t.transactions!;
  if (target.ref) return list.find((r) => r.ref === target.ref);
  return list.find((r) => num(r.id) === target.id && (r.ref == null || r.ref === ''));
}

/** Apply one op in place. `t` must already be a private copy. */
function applyOp(t: FinupTables, op: Op) {
  switch (op.k) {
    case 'txn.add': {
      if (t.transactions!.some((r) => r.ref === op.ref)) return; // already synced
      const row: Row = {
        id: nextId(t.transactions!),
        account_id: op.draft.account_id,
        to_account_id: op.draft.type === 'transfer' ? op.draft.to_account_id : null,
        goal_id: null,
        type: op.draft.type,
        amount: op.draft.amount,
        category_id: op.draft.type === 'transfer' ? null : op.draft.category_id,
        person_id: null,
        counterparty: null,
        note: op.draft.note,
        ref: op.ref,
        sms_body: null,
        status: 'done',
        occurred_at: op.draft.occurred_at,
        created_at: op.at,
        affects_balance: 1,
      };
      t.transactions!.push(row);
      applyBalance(t, row, 1, 1);
      return;
    }
    case 'txn.edit': {
      const row = findTxn(t, op.target);
      if (!row) return; // deleted elsewhere: drop the edit rather than resurrect it
      const mode = modeOf(row);
      applyBalance(t, row, -1, mode);
      const nextMode = mode === 2 && op.draft.type !== 'transfer' ? 0 : mode;
      row.type = op.draft.type;
      row.amount = op.draft.amount;
      row.account_id = op.draft.account_id;
      row.to_account_id = op.draft.type === 'transfer' ? op.draft.to_account_id : null;
      row.category_id = op.draft.type === 'transfer' ? null : op.draft.category_id;
      row.note = op.draft.note;
      row.occurred_at = op.draft.occurred_at;
      row.affects_balance = nextMode;
      applyBalance(t, row, 1, nextMode);
      return;
    }
    case 'txn.del': {
      const row = findTxn(t, op.target);
      if (!row) return;
      applyBalance(t, row, -1, modeOf(row));
      const ref = String(row.ref ?? '').trim();
      if (ref && !t.deleted_refs!.some((d) => d.ref === ref)) {
        t.deleted_refs!.push({ ref, deleted_at: Date.now() });
      }
      const id = num(row.id);
      t.ledger = t.ledger!.filter((l) => num(l.txn_id, -1) !== id);
      t.txn_tags = t.txn_tags!.filter((x) => num(x.txn_id, -1) !== id);
      t.receipts = t.receipts!.filter((x) => num(x.txn_id, -1) !== id);
      t.transactions = t.transactions!.filter((r) => r !== row);
      return;
    }
    case 'acct.add': {
      if (t.accounts!.some((a) => num(a.created_at) === op.created_at && a.name === op.name)) return;
      t.accounts!.push({
        id: nextId(t.accounts!),
        name: op.name,
        type: op.type,
        bank: op.bank,
        last4: op.last4,
        balance: op.balance,
        color_index: op.color_index,
        balance_updated_at: op.created_at,
        archived: 0,
        created_at: op.created_at,
      });
      return;
    }
    case 'acct.edit': {
      const a =
        t.accounts!.find((r) => num(r.created_at) === op.created_at && num(r.created_at) > 0) ??
        t.accounts!.find((r) => num(r.id) === op.id);
      if (a) Object.assign(a, op.patch);
      return;
    }
    case 'acct.balance': {
      const a = t.accounts!.find((r) => num(r.id) === op.id);
      if (a) {
        a.balance = op.balance;
        a.balance_updated_at = op.at;
      }
      return;
    }
    case 'budget.set': {
      const b = t.budgets!.find((r) => num(r.category_id) === op.category_id);
      if (b) b.amount = op.amount;
      else t.budgets!.push({ id: nextId(t.budgets!), category_id: op.category_id, amount: op.amount });
      return;
    }
    case 'budget.del':
      t.budgets = t.budgets!.filter((r) => num(r.category_id) !== op.category_id);
      return;
    case 'goal.add': {
      if (t.goals!.some((g) => num(g.created_at) === op.created_at && g.name === op.name)) return;
      t.goals!.push({
        id: nextId(t.goals!),
        name: op.name,
        target: op.target,
        saved: 0,
        color_index: op.color_index,
        created_at: op.created_at,
      });
      return;
    }
    case 'goal.del': {
      const g = t.goals!.find((r) => num(r.created_at) === op.created_at);
      if (!g) return;
      const id = num(g.id);
      t.goals = t.goals!.filter((r) => r !== g);
      // Same as the app: contributions stay in history but no longer point at a goal.
      for (const x of t.transactions!) if (x.goal_id != null && num(x.goal_id) === id) x.goal_id = null;
      return;
    }
  }
}

/** Pure: returns a new snapshot with `ops` applied on top of `base`. */
export function replay(base: FinupTables, ops: readonly Op[]): FinupTables {
  if (!ops.length) return base;
  const t = structuredClone(normalizeTables(base));
  for (const op of ops) applyOp(t, op);
  return t;
}
