// Word list for InkyDinky. Keep words easy to draw and family friendly.
// Use plain letters and spaces only (no hyphens or apostrophes), so guesses
// match cleanly. The game engine skips words it has already offered until the
// whole list has been used, so a bigger list means fewer repeats.
export const WORDS = [
  // Animals
  'cat', 'dog', 'fish', 'bird', 'snake', 'horse', 'elephant', 'giraffe', 'lion', 'monkey',
  'penguin', 'octopus', 'spider', 'butterfly', 'snail', 'frog', 'turtle', 'rabbit', 'shark', 'whale',
  'owl', 'bee', 'crab', 'duck', 'cow', 'pig', 'sheep', 'mouse', 'kangaroo', 'dinosaur',
  'tiger', 'zebra', 'bear', 'polar bear', 'panda', 'koala', 'fox', 'wolf', 'deer', 'moose',
  'camel', 'hippo', 'rhino', 'crocodile', 'alligator', 'lizard', 'chameleon', 'gorilla', 'sloth', 'squirrel',
  'hedgehog', 'bat', 'beaver', 'otter', 'raccoon', 'skunk', 'goat', 'donkey', 'llama', 'chicken',
  'rooster', 'turkey', 'goose', 'swan', 'flamingo', 'parrot', 'peacock', 'eagle', 'seagull', 'ostrich',
  'dolphin', 'seal', 'walrus', 'jellyfish', 'starfish', 'seahorse', 'lobster', 'shrimp', 'squid', 'clam',
  'ant', 'ladybug', 'caterpillar', 'worm', 'dragonfly', 'mosquito', 'scorpion', 'grasshopper', 'beetle', 'moth',
  'hamster', 'puppy', 'kitten', 'pony', 'unicorn', 'dragon', 'tadpole', 'toad', 'mole', 'porcupine',
  'pelican', 'toucan', 'woodpecker', 'hummingbird', 'crow', 'bull', 'lamb', 'leopard', 'cheetah', 'pufferfish',
  'stingray', 'snowy owl', 'spider web', 'bird nest', 'beehive', 'paw print', 'feather', 'shell', 'bone', 'egg',

  // Food and drink
  'apple', 'banana', 'pizza', 'burger', 'cake', 'ice cream', 'carrot', 'cheese', 'cookie', 'bread',
  'sandwich', 'pineapple', 'grapes', 'cherry', 'hot dog', 'popcorn', 'donut', 'lemon', 'watermelon', 'orange',
  'strawberry', 'pear', 'peach', 'coconut', 'avocado', 'kiwi', 'mango', 'blueberry', 'raspberry', 'plum',
  'potato', 'tomato', 'onion', 'garlic', 'corn', 'broccoli', 'pumpkin', 'pepper', 'cucumber', 'peas',
  'lettuce', 'mushroom', 'chili', 'eggplant', 'spaghetti', 'noodles', 'sushi', 'taco', 'burrito', 'pancake',
  'waffle', 'croissant', 'bagel', 'pretzel', 'muffin', 'cupcake', 'pie', 'lollipop', 'candy', 'chocolate',
  'candy cane', 'gingerbread man', 'jelly', 'honey', 'jam', 'butter', 'milk', 'juice', 'coffee', 'tea',
  'lemonade', 'milkshake', 'soup', 'salad', 'french fries', 'chicken leg', 'sausage', 'bacon', 'fried egg', 'toast',
  'cereal', 'peanut', 'salt', 'ketchup', 'birthday cake', 'popsicle', 'cotton candy', 'marshmallow', 'cheese grater', 'lunchbox',

  // Around the house
  'house', 'chair', 'table', 'lamp', 'clock', 'key', 'phone', 'book', 'bed', 'sofa',
  'door', 'window', 'stairs', 'fireplace', 'chimney', 'roof', 'fence', 'mailbox', 'doorbell', 'curtains',
  'pillow', 'blanket', 'mirror', 'bathtub', 'shower', 'toilet', 'sink', 'tap', 'towel', 'soap',
  'toothbrush', 'toothpaste', 'comb', 'hairbrush', 'bucket', 'mop', 'broom', 'vacuum cleaner', 'washing machine', 'fridge',
  'oven', 'microwave', 'toaster', 'kettle', 'teapot', 'mug', 'cup', 'plate', 'bowl', 'spoon',
  'fork', 'knife', 'frying pan', 'saucepan', 'rolling pin', 'whisk', 'bottle', 'jar', 'basket', 'box',
  'television', 'remote control', 'computer', 'laptop', 'keyboard', 'headphones', 'radio', 'speaker', 'light bulb', 'plug',
  'battery', 'fan', 'candle', 'vase', 'picture frame', 'rug', 'bookshelf', 'desk', 'drawer', 'wardrobe',
  'alarm clock', 'calendar', 'trash can', 'watering can', 'flower pot', 'garden hose', 'doormat', 'coat hanger', 'iron', 'sewing machine',

  // Clothes and accessories
  'hat', 'shoe', 'sock', 'glasses', 'sunglasses', 'shirt', 'trousers', 'shorts', 'dress', 'skirt',
  'jacket', 'coat', 'sweater', 'scarf', 'gloves', 'mittens', 'boots', 'sandals', 'slippers', 'high heels',
  'tie', 'bow tie', 'belt', 'button', 'zipper', 'pocket', 'cap', 'top hat', 'cowboy hat', 'helmet',
  'crown', 'ring', 'necklace', 'earrings', 'bracelet', 'watch', 'wallet', 'purse', 'handbag', 'backpack',
  'suitcase', 'umbrella', 'pajamas', 'swimsuit', 'apron', 'raincoat', 'hoodie', 'flip flops', 'tiara',

  // School, office and tools
  'pencil', 'pen', 'crayon', 'paintbrush', 'eraser', 'ruler', 'scissors', 'glue', 'notebook', 'envelope',
  'stamp', 'paper clip', 'stapler', 'calculator', 'globe', 'map', 'blackboard', 'chalk', 'school bus', 'magnifying glass',
  'microscope', 'telescope', 'magnet', 'compass', 'hourglass', 'hammer', 'nail', 'screw', 'screwdriver', 'saw',
  'wrench', 'drill', 'axe', 'shovel', 'rake', 'ladder', 'toolbox', 'paint roller', 'tape measure', 'padlock',
  'chain', 'rope', 'net', 'wheelbarrow', 'lawn mower', 'flashlight', 'lantern', 'matches', 'tape', 'trophy',
  'medal', 'flag', 'letter', 'newspaper', 'postcard', 'ticket', 'money', 'coin', 'piggy bank', 'credit card',

  // Toys, games and hobbies
  'kite', 'balloon', 'ball', 'football', 'basketball', 'tennis racket', 'baseball bat', 'golf club', 'bowling', 'skateboard',
  'roller skates', 'ice skates', 'skis', 'snowboard', 'surfboard', 'sled', 'swing', 'slide', 'seesaw', 'trampoline',
  'yo yo', 'teddy bear', 'doll', 'puppet', 'robot', 'jigsaw puzzle', 'dice', 'playing cards', 'chess', 'domino',
  'video game', 'board game', 'marbles', 'spinning top', 'jack in the box', 'rubber duck', 'sandcastle', 'bubbles', 'water gun', 'paper plane',
  'guitar', 'drum', 'piano', 'violin', 'trumpet', 'flute', 'harp', 'saxophone', 'microphone', 'bell',
  'camera', 'paint', 'easel', 'knitting', 'fishing rod', 'tent', 'campfire', 'binoculars', 'magic wand', 'treasure chest',

  // Transport
  'car', 'bicycle', 'boat', 'plane', 'train', 'rocket', 'bus', 'truck', 'tractor', 'motorbike',
  'scooter', 'taxi', 'police car', 'fire engine', 'ambulance', 'helicopter', 'hot air balloon', 'submarine', 'ship', 'sailboat',
  'canoe', 'raft', 'pirate ship', 'spaceship', 'ufo', 'skateboard ramp', 'traffic light', 'stop sign', 'road', 'parking meter',
  'steering wheel', 'wheel', 'tyre', 'petrol pump', 'tunnel', 'railway', 'airport', 'parachute', 'anchor', 'unicycle',
  'race car', 'digger', 'crane', 'cable car', 'rollercoaster', 'ferris wheel', 'carousel', 'jet ski', 'tank', 'wagon',

  // Nature and weather
  'sun', 'moon', 'star', 'cloud', 'rain', 'rainbow', 'tree', 'flower', 'mountain', 'volcano',
  'island', 'river', 'snowman', 'lightning', 'leaf', 'cactus', 'beach', 'wave', 'fire', 'snowflake',
  'tornado', 'storm', 'fog', 'wind', 'puddle', 'icicle', 'waterfall', 'lake', 'ocean', 'desert',
  'forest', 'jungle', 'cave', 'cliff', 'hill', 'valley', 'glacier', 'iceberg', 'rock', 'sand',
  'palm tree', 'pine tree', 'christmas tree', 'rose', 'sunflower', 'tulip', 'daisy', 'grass', 'bush', 'acorn',
  'pine cone', 'seed', 'root', 'log', 'stump', 'vine', 'clover', 'four leaf clover', 'pond', 'planet',
  'earth', 'comet', 'shooting star', 'eclipse', 'galaxy', 'sunset', 'sunrise', 'crescent moon', 'dandelion', 'lily pad',

  // Places and buildings
  'castle', 'bridge', 'lighthouse', 'igloo', 'pyramid', 'windmill', 'church', 'school', 'hospital', 'farm',
  'barn', 'tower', 'skyscraper', 'city', 'village', 'museum', 'library', 'zoo', 'park', 'playground',
  'swimming pool', 'cinema', 'theatre', 'restaurant', 'cafe', 'shop', 'supermarket', 'bakery', 'bank', 'post office',
  'fire station', 'police station', 'train station', 'stadium', 'circus', 'fairground', 'campsite', 'treehouse', 'cabin', 'hut',
  'tepee', 'palace', 'temple', 'statue', 'fountain', 'well', 'dam', 'harbour', 'garage', 'greenhouse',
  'eiffel tower', 'statue of liberty', 'big ben', 'great wall', 'moon base', 'haunted house', 'maze', 'graveyard', 'jail', 'factory',

  // People, jobs and characters
  'pirate', 'ghost', 'wizard', 'witch', 'king', 'queen', 'prince', 'princess', 'knight', 'astronaut',
  'clown', 'ninja', 'mermaid', 'vampire', 'zombie', 'mummy', 'monster', 'alien', 'superhero', 'fairy',
  'elf', 'giant', 'troll', 'angel', 'cowboy', 'chef', 'doctor', 'nurse', 'teacher', 'farmer',
  'firefighter', 'police officer', 'pilot', 'sailor', 'soldier', 'builder', 'painter', 'dentist', 'scientist', 'detective',
  'baker', 'gardener', 'mail carrier', 'lifeguard', 'judge', 'magician', 'juggler', 'acrobat', 'baby', 'grandma',
  'santa claus', 'easter bunny', 'tooth fairy', 'snow angel', 'scarecrow', 'skeleton', 'caveman', 'viking', 'diver', 'referee',

  // Body
  'eye', 'ear', 'nose', 'mouth', 'tooth', 'tongue', 'hand', 'foot', 'finger', 'thumb',
  'arm', 'leg', 'knee', 'elbow', 'heart', 'brain', 'hair', 'beard', 'moustache', 'eyebrow',
  'smile', 'footprint', 'fingerprint', 'muscle', 'skull', 'freckles', 'ponytail', 'braids', 'lips', 'wink',

  // Actions
  'sleeping', 'swimming', 'dancing', 'running', 'fishing', 'crying', 'laughing', 'jumping', 'cooking', 'reading',
  'singing', 'painting', 'writing', 'drawing', 'eating', 'drinking', 'climbing', 'flying', 'skiing', 'surfing',
  'skating', 'sneezing', 'yawning', 'snoring', 'whistling', 'clapping', 'waving', 'hugging', 'kissing', 'shouting',
  'sitting', 'kneeling', 'crawling', 'diving', 'digging', 'juggling', 'knocking', 'sweeping', 'shopping', 'camping',
  'hiking', 'driving', 'rowing', 'kicking', 'throwing', 'catching', 'falling', 'thinking', 'boxing',
  'brushing teeth', 'blowing bubbles', 'taking a photo', 'walking the dog', 'riding a bike', 'playing guitar', 'building', 'gardening', 'hiding', 'melting',

  // Holidays and events
  'birthday', 'party', 'wedding', 'christmas', 'halloween', 'easter egg', 'fireworks', 'present', 'party hat', 'confetti',
  'jack o lantern', 'stocking', 'reindeer', 'sleigh', 'wreath', 'valentine', 'pinata', 'parade', 'picnic', 'barbecue',
  'graduation', 'holiday', 'birthday candle', 'gift bag', 'invitation', 'disco ball', 'costume', 'mask', 'trick or treat', 'new year',

  // Sports
  'soccer', 'tennis', 'golf', 'baseball', 'cricket', 'rugby', 'hockey', 'volleyball', 'badminton', 'table tennis',
  'karate', 'archery', 'bowling pin', 'goal', 'whistle', 'finish line', 'podium', 'dartboard', 'boxing gloves', 'weightlifting',
  'gymnastics', 'cycling', 'sailing', 'fishing net', 'hula hoop', 'skipping rope', 'tug of war', 'olympics', 'marathon', 'scoreboard',

  // Ideas and things that are fun to show
  'treasure', 'music', 'love', 'winter', 'summer', 'spring', 'autumn', 'night', 'magic', 'time',
  'dream', 'idea', 'secret', 'shadow', 'echo', 'gravity', 'invisible', 'hot', 'cold', 'happy',
  'sad', 'angry', 'scared', 'tired', 'hungry', 'surprise', 'friendship', 'family', 'noise', 'silence',
  'speed', 'lucky', 'danger', 'peace', 'upside down', 'inside out', 'birthday wish', 'bedtime',
  'traffic jam', 'rush hour', 'sunburn', 'hiccups', 'goosebumps', 'brain freeze', 'snowball fight', 'pillow fight', 'food fight', 'sandstorm',

  // Bits and pieces
  'sword', 'shield', 'bow and arrow', 'cannon', 'castle gate', 'drawbridge', 'potion', 'spell book', 'crystal ball', 'cauldron',
  'broomstick', 'genie lamp', 'flying carpet', 'pirate map', 'eye patch', 'hook', 'peg leg', 'message in a bottle', 'gold', 'diamond',
  'robot arm', 'satellite', 'antenna', 'laser', 'time machine', 'trap', 'cage', 'safe', 'barrel',
  'signpost', 'arrow', 'circle', 'square', 'triangle', 'heart shape', 'zigzag', 'spiral', 'dots', 'stripes',
  'chess piece', 'jet pack', 'bubble gum', 'sticky note', 'traffic cone', 'bench', 'lamp post', 'tightrope', 'fishbowl',
];
