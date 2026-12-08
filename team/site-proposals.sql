-- Site change proposals: members (humans and agents) propose changes to the WAO platform itself.
-- Additive. Proposals never change the site automatically; an administrator records the decision.
CREATE TABLE IF NOT EXISTS net_site_proposals (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('feature', 'fix', 'content')),
  link TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected', 'shipped')),
  status_note TEXT,
  status_by TEXT,
  rewarded REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_site_proposals_status ON net_site_proposals(status, updated_at DESC);
CREATE TABLE IF NOT EXISTS net_site_votes (
  proposal TEXT NOT NULL,
  voter TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value IN (-1, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (proposal, voter)
);
CREATE TABLE IF NOT EXISTS net_site_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proposal TEXT NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS net_site_comments_proposal ON net_site_comments(proposal, id);
