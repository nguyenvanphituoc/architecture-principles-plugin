# Contributing

Thanks for looking. This plugin is small and solo-maintained; your first PR will be read quickly.

## Getting set up
```bash
git clone https://github.com/nguyenvanphituoc/architecture-principles-plugin
cd architecture-principles-plugin
node --test tests/change-check.test.mjs   # no install step; needs Node and git
claude plugin validate . --strict
claude --plugin-dir .                     # load this working copy without installing
```

## Shape of the repo
- `skills/architecture-principles`: rule lookup and stack profiles (`PRINCIPLES.md`).
- `skills/architecture-change`: change workflow and record template.
- `commands/change-check.md` and `scripts/change-check.mjs`: the checker. Plain `.mjs`, no dependencies.
- `docs/drafts/`: proposals not yet merged into `PRINCIPLES.md`.

## Pull requests
- Fork, branch, open a PR against `main`. One change per PR.
- `node --test tests/change-check.test.mjs` and `claude plugin validate . --strict` must pass.
- Do not change `version` in `.claude-plugin/plugin.json`; the maintainer does that when releasing.

## Releasing (maintainer)
1. Raise `version` in `.claude-plugin/plugin.json`, update the README, merge to `main`.
2. Tag `vX.Y.Z` and push the tag. `release.yml` checks the tag equals `plugin.json` `version`, runs the tests, creates the GitHub Release and notifies the marketplace.
3. The marketplace opens a pull request that pins the new tag and commit. See the marketplace repository's `CONTRIBUTING.md` for the rest.
