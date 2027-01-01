## Resume: false-crash graphics fix (PR#2759); aircraft work waits for the school visit

Read `docs/ai-notes/2027-01-01-vehicles-session-status.md` (in this worktree) first: what is merged, what is open and
which decisions hold. Nothing is in flight, and everything this session built is merged and live.

**Next step:** finish PR#2759 (#2748, branch `salvage/issue-2748`): check the two review findings listed in the status
file against the code, fix them test-first in a fresh worktree, run the gfx profile tests, merge on green and check live.
Before that, make sure the GitHub PAT works: it expires 2027-01-03 13:27 Zurich time.

Do not dispatch the hangar (#2714), further aircraft or boats before the school visit in January 2027. The hangar also
needs the user's OK on its wireframe. Use `superpowers:subagent-driven-development` for any implementation.
