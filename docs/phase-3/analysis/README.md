# Phase 3 analysis evidence

Raw outputs captured on 2026-12-08 from PR #10, with rendered images in
`figures/` for the report. cloc 2.12, lizard 1.26.1, Bun 1.4.4 on Linux.
"Before" is the `phase-2` tag.

| File | What it shows |
|---|---|
| `cloc-new-features.txt` | Code, comment and blank lines for the 8 new Phase 3 feature files (937 code lines) |
| `cloc-changed-files-before-after.txt` | The 6 existing files Phase 3 changed, at phase-2 and now (5,055 → 5,038 code lines) |
| `lizard-new-features.txt` | Every function in the new files; no function over CCN 15 (59 functions, average CCN 3.0) |
| `lizard-hotspots-before-after.txt` | Functions over CCN 15 in the changed files: 10 before, 9 after |
| `phase3-feature-tests.txt` | Budget and replay tests: 46 of 46 pass |
| `phase2-regression-tests.txt` | Compaction, transcript search and permission suites: 584 of 584 pass |
| `repo-checks.txt` | `bun run check`: 12 of 12 checks pass |
| `ci-checks.txt` | GitHub Actions on PR #10: 37 passed, 12 API jobs failed for lack of Letta secrets, 9 macOS jobs cancelled, as on the Phase 2 PRs |

See `../code-analytics.md` for the per file before and after table and the
hotspot mitigation notes.
