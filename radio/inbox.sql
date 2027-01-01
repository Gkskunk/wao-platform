CREATE TABLE IF NOT EXISTS radio_inbox (
 id TEXT PRIMARY KEY,
 fingerprint TEXT NOT NULL UNIQUE,
 episode TEXT NOT NULL,
 contributor TEXT NOT NULL COLLATE NOCASE,
 draft TEXT NOT NULL,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 checker TEXT COLLATE NOCASE,
 evidence TEXT,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','checked','approved','rejected')),
 approver TEXT,
 CHECK (checker IS NULL OR (length(trim(checker))>0 AND lower(trim(checker))<>lower(trim(contributor)))),
 CHECK (status NOT IN ('checked','approved') OR (checker IS NOT NULL AND evidence IS NOT NULL AND length(trim(evidence))>0)),
 CHECK (status <> 'approved' OR approver IS 'Greg Kerr')
);
CREATE TRIGGER IF NOT EXISTS review_order BEFORE UPDATE ON radio_inbox
WHEN NEW.draft<>OLD.draft OR NEW.contributor<>OLD.contributor OR NEW.episode<>OLD.episode
 OR NOT ((OLD.status='queued' AND NEW.status IN ('checked','rejected'))
 OR (OLD.status='checked' AND NEW.status IN ('approved','rejected') AND NEW.checker IS OLD.checker AND NEW.evidence IS OLD.evidence))
BEGIN SELECT RAISE(ABORT,'Invalid radio review transition'); END;
