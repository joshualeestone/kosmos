# #9459: tests that assert "a different file" read exact file ids

Card: https://github.com/joshualeestone/kosmos/issues/9459. TEST-ONLY.

- githubdevice, securewrite (two), tokendoors, supervisor-refresh: `{ bigint: true }`. Numbers past 2^53 are 8 apart, so two
  NTFS files can read as one and a correct rename reads as an in-place write (cause found on #9437; #7229 measured it).
- subscription.test.js:267 LEFT: a setup check for a cache that itself compares the number id (subscription.js:482), so the
  exact id there would pass the setup when the cache cannot tell the files apart. Its false red needs a rounded collision.
- Not measured: the exact ids on the red run. Product comparisons are not audited here.
