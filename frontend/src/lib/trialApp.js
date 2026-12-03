// What a free build's app says about its saved data. The server deletes the
// databases of free trial apps after 24 hours (TRIAL_DATABASE_HOURS in
// backend/api/trial.py); apps built with a bought build or with the
// visitor's own AI key keep theirs.
//
// ownKeys: whether the server takes visitors' own AI keys (ALLOW_OWN_KEYS).
// canBuy: whether builds can be bought here (never inside the Android app).
// Only ways to keep the data that this visitor can really use are named.

const DELETED = 'Free trial app: its saved data is deleted after 24 hours.'

export function trialDataNote({ ownKeys, canBuy }) {
  if (ownKeys && canBuy) return `${DELETED} Build it with a bought build or your own AI key to keep it.`
  if (ownKeys) return `${DELETED} Build it with your own AI key to keep it.`
  if (canBuy) return `${DELETED} Build it with a bought build to keep it.`
  return DELETED
}
