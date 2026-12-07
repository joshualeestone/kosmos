# nightlyhour-10346: the nightly full page check runs at 11:00 Central (kosmos#10346)

## Finished looks like
main's browser-checks-full.yml is scheduled at 17:00 UTC (11:00 CST, 12:00 CDT), and the first scheduled run after the merge starts at that hour (read from the run list).

## Decisions
- 17:00 UTC, so winter is 11:00 Central as measured (kosmos#9889 comment 7480837962); summer is 12:00 CDT, also outside cut hours. Cron has no time zone.
- The comment on re-running old nights names the new hour. "Nightly" stays as the run's name.

## Weakest premise
The quiet-hour count covers iPhone jobs only, by the hour a run was created. The result now lands about 13:30 CST, not 06:00.
