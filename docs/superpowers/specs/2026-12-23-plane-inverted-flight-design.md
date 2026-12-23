# Inverted flight: release the bank key upside down and stay there (#2580)

## Intent

A tester wants to fly on their back. Today every roll undoes itself: once the bank key is released, `rollRateTarget`
(`plane.js`) levels the wings the shortest way. Releasing the key **upside down** should keep the plane there, in the
Super Cub and the Venom.

## Behaviour

- **Enter.** The bank key is let go during a roll while the bank is within `invertedBand` = 1.0 rad (57°) of 180°, i.e.
  between about 123° and 237°. The plane settles on its back (roll 180°) and stays. Released anywhere else, the wings
  level as today. At the current roll rate the window is about 0.9 s long (measured: 110° after 2.4 s of holding, 135° after
  2.6 s, 211° after 3.2 s, 249° after 3.5 s).
- **Only the angle at release counts.** A roll released early coasts on for up to 28°; coasting into the window does not
  catch it.
- **Leave.** A bank key rolls the plane the key's way at once, without the 0.6 s hold, on both sides and at any flying speed.
  Let go still inside the window: it settles on its back again. Let go outside: it levels. Kept held: it rolls on through.
- **Pitch in the plane's own frame.** ↓ / S ("nose up") moves the nose towards the ground, ↑ / W towards the sky. World limits are
  unchanged: 70° below the horizon, 20° above. With no pitch key the nose settles at trim, so she holds her height.
- **No loop** starts from inverted flight. A pitch key does not end it. During an ordinary roll with the bank key held, a pitch key
  still breaks the roll (#2421).
- **Pitch held while rolling out:** once the bank leaves the window, #2421 applies and the wings level the rest of the way in
  the key's direction.
- **Stall** ends inverted flight; the plane rolls upright and recovers as today.
- **World edge:** the automatic turn home ends inverted flight, rolls the plane upright and turns it.
- **No turning on the back:** bank yaw and rudder stay 0, as in any roll. To turn, roll upright.
- **Loops are unchanged:** letting go of the pull on top of a loop still half-rolls upright (#2374).
- **Touching down inverted** is a crash, through the existing `landRoll` rule.
- The behaviour is always on. The Realistic mode of #2141 does not exist yet.

## Approaches

1. **A state flag `inverted`, set on release and cleared by rule (chosen).** Explicit, testable, and separable from the levelling
   after a loop, which also passes 180°.
2. **A second rest angle at 180° in the levelling rule, no flag.** Less code, but it would also catch the half roll out of a loop and
   releases that only coast near 180°.
3. **Only in a Realistic mode.** Blocked on #2141, which is undecided, and testers would still not get it.

## Left as it is

- The g readout uses the size of the acceleration, so inverted level flight shows about 1.0 g, not -1.
- No toast, no HUD mark, no new key. The help text for rolls changes, because "the wings level by themselves" is no longer
  always true.

## Tests

`plane.js` is pure, so node tests cover the model. One browser test flies it with real keys. Two existing tests release inside the
new window (after 2.8 s and 3.0 s); their old expectation is what this issue changes, so those samples move out of the window.
