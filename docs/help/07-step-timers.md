# Step timers

Many recipe steps say how long to wait: "simmer for 20 minutes", "bake 25–30 min". Nabbit finds these times and offers a timer for each one, so you do not need a separate kitchen timer.

## Starting a timer

Open a recipe and choose the **Instructions** tab. A step with a time in it shows a chip such as **⏱ 20:00** at the end of the step. Tap it to start the timer. Nothing starts until you tap.

- A range such as "25–30 min" shows **⏱ 25:00 (25–30 min)**. The timer runs for the shorter time, so you can check the dish and carry on if it needs longer.
- A step with two times, such as "cook 1 hour 15 minutes, then rest 10 minutes", gets two chips, one for each.
- Temperatures, amounts, "overnight", "a few minutes" and times longer than 24 hours do not get a chip.
- Nabbit never changes your saved recipe. The chips are worked out from the step text each time you open it.

## Pause, resume and cancel

While a timer runs, its chip counts down and shows **Pause** and **Cancel**. Pause freezes the time left and shows **Resume**. Cancel removes the timer, and the step offers it again.

You can run as many timers as you like, on one recipe or several. Each is independent. Up to 100 timers are kept at once. If you reach that, dismiss a finished one first.

## The tray and the banner

While any timer is running or paused, a **Running timers** tray sits above the bottom bar on every page. It shows the timer that ends soonest and "+N more". Tap **+N more** to see every timer, grouped by recipe. Tap a row to jump straight to that step in its recipe.

Back in a recipe with Ingredients showing, the **Instructions** tab reads "Instructions · 2 timers" while that recipe has timers running or paused, so you can tell without switching tabs.

When a timer finishes, a **Finished timers** banner appears under the top bar, on whatever page you are on, with a **Dismiss** button on each row. It stays until you dismiss it. Press Escape on a row to dismiss it with the keyboard. If several timers finish, the banner shows the newest three and "+N more".

## Sound, vibration and notifications

When a timer finishes, Nabbit plays a short chime, repeating every few seconds for up to a minute. It also vibrates on phones that allow it.

- **Sound needs a tap first.** Browsers do not let a page make a sound until you have touched it. If a timer finishes before you have touched the page since it loaded, the chime plays at your first tap, as long as the timer finished less than a minute ago.
- **Notifications.** The first time you start a timer, your browser asks whether Nabbit may send notifications. If you allow it, a timer that finishes while Nabbit is in the background, or while you are in another app, shows a notification. Tapping it opens the recipe at that step. If you say no, Nabbit does not ask again and the banner still appears. You can change this in your browser settings.
- Nabbit never asks for permission when it first opens, only when you start a timer.

## Limitations

- **Timers are not shared between browser tabs or devices.** They are kept in the browser you started them in. If you open Nabbit in a second tab, each tab keeps its own copy, and the last change saved wins.
- **A hidden page can be late.** Browsers slow down pages you are not looking at. A timer can finish up to about a minute late on a hidden page. The time shown is always worked out from when the timer should end, so it is right as soon as you look.
- **A late timer says how long ago it finished.** If Nabbit was closed when a timer ended, the banner reads "finished 7 minutes ago". There is no chime for a timer that finished more than a minute ago.
- **Old timers are cleared.** A finished timer you did not dismiss, or a paused one you left, is removed after 24 hours.
- **The device clock rules.** Timers use your device's clock, so setting the clock forward makes a timer finish early.
- **Nothing is sent anywhere.** Timers live only in your browser. They are not saved with the recipe and are not on any server.

## How the check works

When you open a step, Nabbit reads its text for a number followed by a time unit (seconds, minutes or hours, in words or short forms such as "20m" or "1 hr 30 min"), including ranges and compounds. It only offers a chip when the result is between one second and 24 hours. One-letter units count when a number comes straight before them, so "1 m of ribbon" would offer a one-minute chip. A chip is only an offer: nothing happens until you tap it.
