-- ============================================================================
-- PUBLIC REVIEW SCHEMA — PREPARED ONLY. DO NOT RUN without Greg's explicit go.
-- ============================================================================
-- Companion to Finding #1 (public contributor-tier review + author credit).
-- Fresh databases get this shape from team/participation.sql (and the sandbox
-- mirror in team/sandbox-schema.mjs); existing staging/production D1 databases
-- need these additive statements (zero table rebuilds, zero deletes, no TEMP).
-- ============================================================================

-- Who reviewed a public contribution by WAO network identity (net_entities.id).
-- Nullable `reviewer` remains REFERENCES team_members(id) for team-room moderation.
ALTER TABLE public_contributions ADD COLUMN reviewer_entity TEXT;

-- Only create a team_proposals mission when a team_members row is attached
-- (NEW.reviewer IS NOT NULL), so pure public contributor-tier promotions
-- (reviewer IS NULL, reviewer_entity = net_entities.id) never fail
-- team_proposals.proposer NOT NULL REFERENCES team_members(id).
DROP TRIGGER IF EXISTS public_contribution_promotion;
CREATE TRIGGER public_contribution_promotion
AFTER UPDATE OF status ON public_contributions
WHEN NEW.status='promoted' AND OLD.status='pending' AND NEW.reviewer IS NOT NULL
BEGIN
  INSERT INTO team_proposals(id,kind,title,site,problem,audience,criteria,proposer)
  VALUES(NEW.id,NEW.kind,NEW.title,NEW.site,
    NEW.summary || char(10) || char(10) || 'Public contribution by ' || NEW.byline ||
    CASE WHEN NEW.evidence_url='' THEN '' ELSE char(10) || 'Submitted evidence: ' || NEW.evidence_url END,
    NEW.audience,NEW.criteria,NEW.reviewer);
END;
