# Clippings ✂️

Cut a headline from words your subreddit already posted. The sub votes. The prize is the title of tomorrow's post.

No author writes the puzzle and there is no AI in it: every tile is a word cut from this subreddit's own recent posts and comments, so the daily game is the community's own text.

## How to play

1. **Cut.** Today's tiles are words cut from the sub's recent posts and comments. If a recent post makes a good story, the composer links it ("Headline this: …"); otherwise it says "Headline anything".
2. **File.** Tap 2 to 8 tiles onto the rail and file your headline. One line per person per edition. It is typeset as a ransom-note line, and you get your **SCOOP** at once: the tiles nobody filed before you today.
3. **Judge.** Vote on up to 6 pairs of other readers' headlines a day: "Which one runs?"
4. **Close.** At the daily close the top headline **becomes the title of the next daily post**, with a byline, and the front page credits where the words came from.

Any Clippings post opens today's edition. Older posts show which headline ran.

## Why it's different

- **Your sub is the puzzle.** The same game reads differently in every community, because the words are theirs.
- **The winner lands in the feed.** Tomorrow's post title is a real redditor's headline, credited to them.
- **Fair voting.** The top line has the best pair win rate, discounted when few pairs were judged, so 7 wins of 10 beats 1 of 1.

## For moderators

- **Safety first.** A word blocklist runs before any tile is cut: an obscenity list (with l33t variants), harm and violence verbs, a tier of words that are never cut, and your own extra blocked words (app settings). Harmful combinations are refused at filing.
- **Quiet days still work.** The source widens to the last 7 days, then to up to 3 source subreddits you name in the app settings, then tops up with clearly labelled **HOUSE** tiles, which never count toward a scoop.
- The app creates the daily posts and writes post and user flair.

## Privacy & safety

Everything runs on Reddit's own infrastructure. **No external services, no outbound network calls, no AI at runtime.** Game state lives in Reddit-hosted Redis, scoped to the subreddit the app is installed in. Usernames are never stored with tiles; the front page shows only how many threads and redditors the tiles came from. All posts and comments are made by the app account, never as you.

## Links

- Source (MIT): https://github.com/edycutjong/clippings
- Built for Reddit's Game of the Day hackathon (2026)
