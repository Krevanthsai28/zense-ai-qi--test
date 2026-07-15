#!/usr/bin/env bash
# Create GitHub branch rulesets that make the CI gate mandatory.
#
# What this enforces once run:
#   development : no direct pushes — changes arrive via PR, PR needs the
#                 "CI OK" status check green + 1 approving review.
#   main        : no direct pushes — promote via PR from development, PR
#                 needs "CI OK" green. No review required (the dev->main
#                 promotion PR is opened by the release owner).
#
# Prerequisites:
#   - gh CLI installed and authenticated (gh auth login) with admin rights
#     on the repository.
#   - .github/workflows/ci.yml merged and having produced at least one
#     "CI OK" check run (open any PR once) — otherwise the check name
#     won't autocomplete in the UI, though the API accepts it regardless.
#
# Usage:
#   bash scripts/setup-branch-protection.sh [owner/repo]
#
# Rulesets are visible/editable under: Repo Settings -> Rules -> Rulesets.
# To allow emergency bypass, add yourself under "Bypass list" in the UI
# (Repository admin role) — by default NOBODY can bypass, including admins.

set -euo pipefail

REPO="${1:-QE-CoE/zense-ai-qi-demo}"

command -v gh >/dev/null || { echo "ERROR: gh CLI not installed (https://cli.github.com)"; exit 1; }
gh auth status >/dev/null || { echo "ERROR: run 'gh auth login' first"; exit 1; }

existing_rulesets=$(gh api "repos/$REPO/rulesets" --jq '.[].name' 2>/dev/null || echo "")

create_ruleset() {
  local name="$1" payload="$2"
  if echo "$existing_rulesets" | grep -qx "$name"; then
    echo "SKIP: ruleset '$name' already exists (edit it in Settings -> Rules -> Rulesets)"
    return 0
  fi
  echo "$payload" | gh api "repos/$REPO/rulesets" -X POST --input - >/dev/null
  echo "CREATED: ruleset '$name'"
}

# ─── development: PR + CI OK + 1 review ─────────────────────────────────
# Repository admins can bypass via the PR flow ("Merge without waiting for
# requirements") — needed because PR authors can't approve their own PRs and
# the release owner reviews everyone else's. Direct pushes stay blocked.
create_ruleset "protect-development" '{
  "name": "protect-development",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [
    { "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request" }
  ],
  "conditions": { "ref_name": { "include": ["refs/heads/development"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 1,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["merge", "squash"]
    }},
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": false,
        "required_status_checks": [ { "context": "CI OK" } ]
    }}
  ]
}'

# ─── main: PR + CI OK, branch must be up to date (deploy branch) ────────
create_ruleset "protect-main" '{
  "name": "protect-main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["merge"]
    }},
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": true,
        "do_not_enforce_on_create": false,
        "required_status_checks": [ { "context": "CI OK" } ]
    }}
  ]
}'

echo ""
echo "Done. New workflow:"
echo "  feature branch -> PR into development -> CI OK + review -> merge"
echo "  development    -> PR into main        -> CI OK          -> merge -> auto-deploy"
echo ""
echo "Direct pushes to development and main are now rejected."
