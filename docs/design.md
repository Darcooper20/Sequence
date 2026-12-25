# Rowdy Jacks: design and build plan

Approved 2026-12-23. "Rowdy Jacks" is a working name.

## Intent

A private, live, online version of the five-in-a-row card and chip game, for one
family on their phones. Android app plus an installable web app (PWA).

**Not in version 1:** chat, public matchmaking, rankings, ads, Play Store release,
turn-by-day play with push notifications.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Chosen:** one web app, thin Android wrapper, Cloudflare server | One codebase; every device updates together; needs a Cloudflare account |
| Native Android app plus separate PWA | Two games to build and keep in step |
| Web app with Firebase | Hiding hands and checking moves takes more setup |

## Rules implemented

- 10 x 10 board, four free corners; every non-jack card appears twice. Two 52-card decks.
- Two or three sides, equal team sizes, 2 to 12 people. Turns alternate between sides.
- Hand size: 2 people 7; 3-4 people 6; 6 people 5; 8-9 people 4; 10 or 12 people 3.
- Two-eyed jacks (clubs, diamonds) are wild. One-eyed jacks (spades, hearts) remove
  an opponent's chip that is not in a completed sequence.
- Dead card (both spaces covered): swap once per turn, then play as normal.
- A second sequence may share at most one chip with an earlier one of the same side.
- Two sides: two sequences win. Three sides: one wins.
- Deck empty: reshuffle discards. Nobody able to move: draw.

Our calls: cards are drawn automatically, completed sequences are detected
automatically. The board layout is the one the family chose (see 1.3.0).

## Structure

- `shared/` rules engine, bots, message types. Pure functions, no I/O.
- `worker/` Cloudflare Worker plus one Durable Object per room.
- `src/` Preact interface.
- `android/` Trusted Web Activity wrapper.

The server owns the state. Clients send intents and receive only their own hand.
Each seat has a secret token kept on that device, used to reconnect.

## Build order

1. Rules engine, with tests for every rule above and simulated full bot games.
2. Room server: create, join, bots, start, play, reconnect, turn timer, rematch.
3. Interface: home, lobby, table, result, rules. Offline shell and install support.
4. End-to-end play test with two real browser clients and bots.
5. Android wrapper.

## Failure cases to test

- Two people act at once, or a tap is sent twice: the second is rejected cleanly.
- Someone's phone sleeps mid-game: seat held, game resumes on return.
- Someone never returns: the host can hand their seat to the computer, or a turn timer plays for them.
- Joining a full, started or non-existent room: a clear message.
- Malformed or oversized messages: ignored without harming the room.

## Added in 1.1.0

- Family scoreboard: shared by everyone who plays together, matched by player name. Only games with two or more people count.
- Fixed messages rather than typing, so nothing unkind can be sent.
- Hints use the computer player's judgement and only the cards that player can see.
- Pictures are seen by everyone. Chip design, sound and board direction are per phone.
- The board was two spirals that met in the middle. Replaced in 1.3.0.

## Changed in 1.3.0

- The board follows the layout in the family's reference picture. The picture shows the 9 of
  clubs three times and the 8 once, so the first of the pair in row 8 is the 8 of clubs.

## Changed in 1.4.0

- The computer never plays for a person unless the host taps Use computer or picks a turn limit.
  New games have no turn limit. Leaving a game keeps the seat, and a rematch cannot
  start with the computer in the place of someone who left.
- With a turn limit, someone who drops out during their turn gets at least 60 seconds to return.
- Computer players are marked during the game, and a move made for a person says so.
