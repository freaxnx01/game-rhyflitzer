## Resume: plane controls and Venom features; the future story is merged

Read `docs/ai-notes/2026-12-13-plane-session-status.md` (in this worktree) first: it lists everything merged on
2026-12-11..16, the open issues with the decisions already taken, the dispatch order and the session's lessons.

**Next step:** the future-mode story (#2112 etc.) is done and merged. Ask the user which plane issue to enrich first
(recommended: #2134 rudder Q/E, then #2135+#2141 flight mode/gear/flaps, then #2137 eject — they all touch
`planeInput`, so one after another), and start #2130 Ente, #2131 top speed, #2132 Venom cockpit (Fable for visuals),
#2133 plane HUD in parallel. Use `/enrich`, then dispatch via the pipeline (`ai-implement`); merges need the user's OK.
Use `superpowers:subagent-driven-development` for any implementation done in this session.
