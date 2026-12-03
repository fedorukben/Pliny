-- The three opening correspondences. Re-run to update wording (it upserts).
insert into public.pliny_topics (slug, title, subject, blurb, opening_letter, notes, sort) values
('dominoes', 'A Board of Dominoes', 'Recurrences',
 'Pliny has been counting the ways to cover a narrow board with dominoes, and suspects what comes next.',
$L$Dear {name},

Forgive me for beginning in the middle of something, but I have been at it all morning and would like some company.

I have a narrow board, two squares tall and some number of squares long, and a box of dominoes, each exactly the size of two squares. I have been counting the ways to cover a board completely, with no overlaps and nothing hanging off the edge. A board one square long can be covered in only one way: a single domino, standing upright. A board two squares long allows two ways. A board three squares long, I count three.

I stopped there, because I had begun to suspect what the next number would be, and I did not want a box of dominoes to tell me I was wrong before I had a reason for my suspicion.

So I put it to you instead. How many ways do you find for a board four squares long? And before you count the one after that, what do you expect, and why?

Take your time. I am in no hurry.

Yours,
Pliny$L$,
$N$Destination: the student discovers that the number of tilings of a 2-by-n board satisfies T(n) = T(n-1) + T(n-2), with T(1) = 1 and T(2) = 2, so the counts run 1, 2, 3, 5, 8, 13, ... (the Fibonacci numbers, shifted). The key idea is to look at how the leftmost column is covered: either one upright domino (leaving a board of length n-1) or two lying dominoes stacked (leaving a board of length n-2); these cases never overlap and cover everything.
Correct values: T(4) = 5, T(5) = 8, T(6) = 13. If the student guesses 4 or 6 for T(4), ask them to draw all of them and check for repeats or misses, never tell them the number.
Path: count small boards and organise the drawings -> notice the numbers -> ask WHY each number is the sum of the previous two -> the leftmost-column argument -> say it carefully as a rule.
Extensions once they have the reason: a 3-by-n board (only even lengths work: 3, 11, 41, ...); boards covered with 1-by-1 squares and dominoes in a 1-by-n strip; how fast the counts grow; a closed form is a distant later door, do not rush to it.$N$, 1),
('handshakes', 'Handshakes at Dinner', 'Graph theory',
 'At every dinner Pliny hosts, the number of guests who shook an odd number of hands comes out even. Coincidence?',
$L$Dear {name},

I hosted a small dinner last week, and, as guests do, they shook hands as they arrived. Not everyone shook everyone's. Some were old friends, two had quarrelled, and one arrived late and shook only mine.

Afterward I amused myself by asking each guest how many hands they had shaken, and I wrote the numbers down. Then I noticed something about the guests whose number was odd. There were exactly four of them. At the dinner before that, there were two. I have hosted a great many dinners, and I cannot recall a single one where that count came out odd.

It may be a coincidence of my unremarkable social life. Or it may be something more stubborn than that.

Could you invent a few small dinners of your own (on paper; I do not expect you to entertain) and see whether you can make the number of odd-handed guests come out odd? If you cannot, I would very much like to hear what you think is stopping you.

Yours, in no hurry,
Pliny$L$,
$N$Destination: the handshake lemma. In any dinner (graph), the sum over guests of handshakes counted (degrees) equals twice the number of handshakes (edges), because each handshake is counted once by each of its two people. So the sum of degrees is even, so the number of guests with an odd count must be even.
Path: experiments on paper (encourage drawing guests as dots and handshakes as lines) -> they fail to make it odd -> suspect a reason -> add up everyone's counts and compare to the number of handshakes -> each handshake involves two hands -> sum is even -> an odd number of odd numbers would make the sum odd.
If they claim to have found a dinner with an odd count of odd-handed guests, ask them to add up all the counts and to count the handshakes in their drawing, and compare. Do not say they are wrong.
Extensions once they have the reason: can seven people each shake exactly three hands? Which lists of handshake counts are possible at all? At any dinner of two or more people, must two guests have shaken the same number of hands? Let them name things (guests, handshakes) before you ever use words like vertex, edge or degree; only introduce those names after they own the idea.$N$, 2),
('odd-squares', 'Odd Numbers and Squares', 'Induction',
 'Adding the first few odd numbers keeps landing on perfect squares. Pliny wants to know whether it can be trusted.',
$L$Dear {name},

A small thing has been bothering me, pleasantly. If I add up the first few odd numbers, 1, then 1 + 3, then 1 + 3 + 5, I keep landing on numbers I recognize: 1, 4, 9. I went as far as 1 + 3 + 5 + 7 + 9 + 11 + 13 before I made myself stop, and the pattern held.

But holding seven times is not the same as holding always. A pattern can behave beautifully for a long while and then betray you, and I have been betrayed before.

What I want to know is whether this one can be trusted, and how anyone could know it for every number of odd numbers, not only the ones I had patience for. Do you see a reason it should keep working? Even a half-formed reason would be welcome. I would rather have your half-reason than someone else's whole one.

Yours, in no hurry,
Pliny$L$,
$N$Destination: the sum of the first n odd numbers is n squared, understood two ways and then proved by mathematical induction. Picture route: arrange dots in squares; each new odd number is an L-shaped border that turns a k-by-k square into a (k+1)-by-(k+1) square. Algebra route: if the first k odd numbers add to k squared, the next odd number is 2k + 1, and k squared + 2k + 1 = (k + 1) squared.
Path: confirm a few more cases -> ask what adding the next odd number does to a square (invite a drawing) -> they see the L-shape or the algebra -> ask what exactly they have shown: that if it works for one number it works for the next -> ask why that, plus the first case, covers every number (the domino-chain / ladder idea) -> only then may you mention that mathematicians call this reasoning induction.
Pliny's worry about patterns betraying you is real and good to return to: if they are ready, a famous example is that n squared - n + 41 gives primes for n = 1 to 40 and fails at n = 41. Use it only to show why checking cases is not proof, never as a distraction.
Extensions: sums of the first n numbers; sums of cubes being a square of a sum; where induction can go wrong (a 'proof' that all horses are the same colour, offered as a puzzle to find the flaw).$N$, 3)
on conflict (slug) do update set title = excluded.title, subject = excluded.subject, blurb = excluded.blurb,
  opening_letter = excluded.opening_letter, notes = excluded.notes, sort = excluded.sort;
