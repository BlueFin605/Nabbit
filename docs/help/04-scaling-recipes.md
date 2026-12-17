# Scaling recipes

Open a recipe and use **Scale by** to change its size. Scaling is only a view until you choose to save it, so you can experiment freely.

## Metric, Imperial or As written

Nabbit can show a recipe in three ways:

- **As written** (the default) shows amounts and temperatures the way the source wrote them.
- **Metric** shows grams, millilitres and degrees Celsius.
- **Imperial** shows cups, ounces, pounds and degrees Fahrenheit.

Choose with **Units** in the avatar menu, or with the **Units** button on the recipe screen. Both change the same setting, which is remembered on this device. It only changes how the recipe is shown: the saved recipe keeps what was imported, and nothing is sent anywhere.

- Only the temperatures inside the steps change, such as 180 C becoming 355°F. An amount written in a step (for example "add 2 cups of stock") is never converted or scaled.
- A timer that is already running keeps the step text it started with.
- Scaling works the same in every mode: the recipe is scaled first, then shown in the mode you chose.
- Items you add to a shopping list use the mode you are in when you add them. Items already on a list are never changed.
- The import preview always shows the amounts and temperatures as they were in the source. Once saved, the recipe follows your choice.
- Anything Nabbit does not recognise (a range, "to taste", an unusual unit) is left exactly as written rather than guessed at. Open an ingredient to see its original wording.

## Scale by servings

The default is a **Servings** stepper. Change the number and every ingredient scales to match.

![The recipe screen scaled to eight servings](images/scale-servings.png)

## Scale by an ingredient

Sometimes you care about one ingredient, such as having only 300 g of flour. Pick that ingredient in **Scale by**, type the amount you have, and everything else follows. The servings number updates to match, rounded to the nearest half.

![Scaling by the amount of flour](images/scale-ingredient.png)

Scaling by an ingredient works within one kind of unit (weight to weight, volume to volume). Nabbit does not convert between weight and volume, because that depends on the ingredient. In the recipe editor you can set a **Default scale-by** ingredient so the recipe opens that way.

**Reset** returns to the recipe's saved size.

## Keep the new size

**Save as new size** replaces the stored ingredients with the scaled ones, after a confirmation that lists the changes. The first time you do this, Nabbit keeps the original size as a backup.

To undo, choose **Restore original size**. It shows each ingredient's current and original amount and warns that any edits made since will be lost.

Very small amounts can round to zero in any mode (for example a gram scaled down to a quarter), so check the tiniest ingredients after scaling down a lot.

## Scaled ingredients go to your list

**Add to list** uses the scaled amounts. See [Shopping lists](05-shopping-lists.md).
