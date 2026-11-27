// HOUSE tiles: our own newsroom word list, used ONLY on thin days to top the tray up to 16, always labelled HOUSE.
// Written for this game; a unit test asserts none of them is blocked or in the SENSITIVE tier.
export const HOUSE_WORDS: readonly string[] = (
  "scandal exclusive local mayor council village parish neighbor landlord tenant committee bakery pigeon goose ferret " +
  "llama badger walrus otter hamster parrot penguin lobster pickle mustard gravy biscuit crumpet waffle pancake noodle " +
  "turnip cabbage parsnip lentil soup casserole teapot kettle toaster blender spatula ladle saucepan fridge freezer " +
  "sofa curtain carpet wallpaper attic cellar garage shed hedge lawn gnome fountain lamppost bicycle scooter tractor " +
  "ferry tram bus parade festival bingo raffle trophy medal ribbon rosette contest pageant choir brass band banjo " +
  "kazoo tuba ukulele accordion tambourine mystery riddle rumor gossip verdict appeal petition protest rally strike " +
  "budget tax refund invoice receipt coupon bargain auction jumble sale treasure fortune jackpot lottery ticket " +
  "weather drizzle fog puddle thunder hail sleet heatwave blizzard rainbow sunrise moonlight comet planet rocket " +
  "astronaut alien saucer robot gadget gizmo widget doodad sprocket lever button switch puzzle jigsaw crossword " +
  "dentist plumber baker butcher barber tailor janitor librarian postman milkman grandma grandpa auntie uncle cousin " +
  "toddler teenager pensioner wizard knight dragon goblin pirate captain admiral sheriff detective inspector witness " +
  "suspect alibi clue footprint whisper shout giggle sneeze hiccup yawn snore nap picnic barbecue potluck buffet " +
  "dessert pudding custard trifle jelly sprinkles frosting cupcake doughnut bagel pretzel nacho burrito dumpling " +
  "spaghetti meatball sausage bacon omelet porridge cereal yogurt cheese cheddar brie pickles olive anchovy sardine " +
  "mayonnaise ketchup gravy boat sandal slipper bonnet scarf mitten umbrella suitcase passport postcard stamp " +
  "telegram headline deadline edition column scoop rumour correction sources insider leak upset comeback " +
  "victory triumph flop fiasco blunder mixup kerfuffle hubbub uproar frenzy craze fad trend sensation miracle wonder"
)
  .split(/\s+/)
  .filter((w, i, all) => w && all.indexOf(w) === i);
