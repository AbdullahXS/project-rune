/**
 * Words a designer uses for the same or a neighbouring thing. Each line is one group; a word may be
 * in several. Singular, lower case.
 */
const GROUPS = `
sea ocean beach coast shore wave marine
water sea lake river rain liquid drop
mountain hill peak alps rock landscape
forest tree wood woodland jungle nature
tree plant forest leaf
plant leaf flower botanical houseplant fern foliage
flower blossom bloom floral rose tulip daisy petal
grass meadow field lawn
sky cloud air heaven
sunset sunrise dusk dawn evening golden
night dark star moon midnight
winter snow ice frost cold christmas
christmas xmas holiday festive bell
autumn fall
summer sun warm beach
desert sand dune
city town urban skyline street building
building architecture house facade tower
house home building interior
interior room indoor furniture
road street path way track asphalt
animal wildlife creature
bird feather songbird
dog puppy pet
cat kitten pet
food meal dish kitchen cooking
fruit apple berry orange lemon
drink beverage coffee tea wine cup
coffee cafe espresso cup drink
bread bakery croissant pastry
wood timber wooden plank oak plywood
stone rock marble granite pebble
brick wall masonry
wall plaster brick concrete
concrete cement
metal steel iron rust copper
fabric cloth textile cotton denim linen
leather hide
tile floor mosaic
floor ground tile parquet
paper cardboard
texture surface material pattern
light lamp lighting bulb glow
lamp light lantern bulb
studio softbox photostudio
hdr hdri environment light
chair seat stool armchair sofa
sofa couch settee
table desk
book reading library
clock watch time alarm
camera photo photography
photo picture photograph image
drawing illustration sketch doodle
people person human figure
music melody instrument song
drum percussion beat
bell chime ring
click tap press button
whoosh swoosh swish sweep transition
impact hit bang boom thud
magic sparkle fantasy
storm thunder rain weather
fire flame burn campfire
steam smoke fog mist
handwriting script brush cursive handwritten
serif roman classic elegant
sans grotesque grotesk modern
mono monospace code typewriter
display headline poster title
retro vintage old antique
pixel bitmap arcade 8bit
blackletter gothic medieval fraktur
email mail envelope letter message
phone telephone mobile call smartphone
settings gear cog preferences options
trash bin delete remove garbage
search find magnifier magnifying
user person account profile people
cart basket shopping shop
shop store shopping market
money cash dollar payment coin currency
lock secure security password padlock
chart graph statistics analytics diagram
edit pencil pen write
heart love like favourite
star favourite rating
arrow direction pointer
location map pin place marker
calendar date schedule
chat message comment speech bubble
video film movie camera
sound audio volume speaker
picture image photo
colour color palette
grey gray
favourite favorite
jewellery jewelry
aeroplane airplane plane flight
lorry truck van
bicycle bike cycle cyclist
rubbish trash garbage
`;

let related: Map<string, Set<string>> | undefined;

function groups() {
  if (related) return related;
  related = new Map();
  for (const line of GROUPS.trim().split("\n")) {
    const group = line.split(" ");
    for (const one of group) {
      const known = related.get(one) ?? new Set();
      for (const other of group) if (other !== one) known.add(other);
      related.set(one, known);
    }
  }
  return related;
}

/** Neighbours of a word, without the word itself. */
export const relatedTo = (word: string): ReadonlySet<string> => groups().get(word) ?? new Set();

/** Every word that has neighbours. */
export const relatedWords = (): Iterable<string> => groups().keys();
