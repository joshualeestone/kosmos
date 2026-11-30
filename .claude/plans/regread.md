# Plan: regread (kosmos#9440 item 1)

Cause read from the failure: the registry read's 8 s limit killed a cold PowerShell on a loaded Windows runner, the read fell back to the opener list, and PSModulePath was missing (run 46322339617).

1. Make the read's limit a module value (8 s default, unchanged for a person's open) with a test seam. Done.
2. The real-registry arm gives the read 30 s and names how the last read went in its failure message. Done.
3. Seams excused in engine.reachable.test.js. Done.
4. Review 1 (0 BLOCKER; stderr added; product warning filed as #9444), full validation, proof, PR, merge after the 0.8.37 hold.
