/**
 * Collects short, free video clips from hand-picked Wikimedia Commons categories into
 * src/lib/stock/footage-library.json, which the site searches itself: Commons limits searches per server, so asking it
 * live for every visitor fails too often. Licences and suitability are checked by the same code as live results.
 *   node scripts/build-footage-library.mjs              everything (about half an hour)
 *   node scripts/build-footage-library.mjs cats snow    only these categories, merged into the file
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRequest, normalizeResponse } from "../src/lib/stock/providers.ts";

const OUT = new URL("../src/lib/stock/footage-library.json", import.meta.url);
const PER_CATEGORY = 24;
/** Another page of a category is fetched only when the first gave fewer than this. */
const ENOUGH = 10;
/** Commons allows only a few of these requests a minute. */
const PACE_MS = 6000;
// "Videos of <category>: other words people type for it"
const CATEGORIES = `oceans: ocean sea water waves nature
water waves: ocean sea beach nature
beaches: beach ocean sea sand coast summer nature
seas: ocean sea water nature
coastal landforms: coast ocean sea cliff nature
tides: ocean sea beach nature
rivers: river stream water nature
streams: river stream creek water nature
waterfalls: waterfall river water nature
lakes: lake water nature
water: water nature
water droplets: water drop rain macro
fountains: fountain water city park
geysers: geyser steam iceland nature
glaciers: glacier ice snow mountain nature
frozen bodies of water: ice frozen lake winter nature
ice: ice frozen winter
snow: snow winter snowing weather nature
hail: hail storm weather
rain: rain raining weather nature
rainbows: rainbow sky weather
fog: fog mist weather nature
clouds: clouds sky timelapse weather nature
lightning: lightning storm thunder weather sky
thunderstorms: storm lightning thunder rain weather
winds: wind weather nature
sunsets: sunset sun sky evening nature
sunrises: sunrise sun sky morning nature
night: night dark city sky
polar aurora: aurora northern lights sky night nature
forests: forest trees woods nature
trees: tree forest leaves nature
plants: plant green garden nature
nature: nature landscape
nature of Tokyo: nature japan park
nature of France: nature landscape
nature of Japan: nature japan
mountains: mountain hills landscape nature hiking
mountains of Switzerland: mountain alps landscape nature
mountains of Slovenia: mountain alps landscape nature
deserts: desert sand landscape nature
wetlands: wetland water nature
volcanic eruptions: volcano lava fire nature
fire: fire flames campfire
bonfires: fire flames campfire night
burning candles: candle flame fire light
fireworks: fireworks celebration new year night festival
satellites: satellite space technology
Earth: earth globe planet space
rocket launches: rocket launch space
planets: planet space
lunar eclipses: moon eclipse space night sky
solar eclipses: sun eclipse space sky
animals: animal wildlife nature
swimming animals: animal water swimming
dogs: dog pet animal puppy
cats: cat pet animal
kittens: cat kitten pet animal
playing cats: cat pet animal funny
pet rabbits: rabbit bunny pet animal
horses: horse animal farm
horse riding: horse riding sport
cattle: cow cattle farm animal
grazing cattle: cow cattle farm animal grass
sheep: sheep lamb farm animal
goats: goat farm animal
chickens: chicken hen farm bird animal
ducks: duck bird water animal
Cygnus olor: swan bird water animal
geese: goose bird animal
flocks of birds: birds flying sky animal
birds eating: bird animal nature
Aves: bird animal nature
Phoenicopteridae: flamingo bird pink animal
Pavo cristatus: peacock bird animal
Psittacidae: parrot bird animal
Spheniscidae: penguin bird animal
butterflies: butterfly insect flower nature
Apidae: bee insect flower honey nature
beekeeping: bee honey farm
Araneae: spider insect animal
snails of Slovenia: snail animal nature
fish: fish underwater animal aquarium
coral reefs: coral reef underwater fish sea ocean
marine life: underwater fish sea ocean animal
underwater diving: diving underwater sea ocean sport
Aquarium Paradise: aquarium fish underwater
Cnidaria: jellyfish underwater sea
whales: whale ocean sea animal
Delphinidae: dolphin ocean sea animal
Testudines: turtle tortoise animal
Elephantidae: elephant wildlife animal safari
Panthera leo: lion wildlife animal safari
Panthera tigris: tiger wildlife animal
Panthera pardus: leopard wildlife animal safari
Giraffa camelopardalis: giraffe wildlife animal safari
Equus quagga: zebra wildlife animal safari
primates: monkey ape wildlife animal
Ailuropoda melanoleuca: panda bear wildlife animal
Suricata suricatta: meerkat wildlife animal
Cervidae: deer wildlife animal forest
wolves: wolf wildlife animal
squirrels eating: squirrel wildlife animal
cities: city urban buildings skyline
buildings: building architecture city urban
architecture: building architecture city
bridges: bridge river city architecture
castles: castle building history architecture
churches: church building religion architecture
Buddhist temples: temple buddhist religion asia
temples: temple religion architecture
lighthouses: lighthouse sea coast
road traffic: traffic cars road street city driving
roads: road car driving travel
road junctions: traffic cars road street city
road tunnels: tunnel road car driving
driving: driving car road travel
automobiles: car vehicle driving road
motorcycles: motorbike motorcycle vehicle road
bicycles: bike bicycle cycling
cycling: bike bicycle cycling sport
buses: bus transport city street
trams: tram transport city street
trains: train railway transport travel
passenger trains: train railway transport travel
steam locomotives: steam train railway vintage
rail transport with onboard view: train railway window travel
train stations: train station railway travel people
high-speed trains: fast train railway travel
escalators: escalator stairs people city
elevators: elevator lift building
aircraft landings: airplane plane landing airport flight travel
aircraft take offs: airplane plane takeoff airport flight travel
airliners: airplane plane airport flight travel
hot air balloons: balloon sky flight travel
paragliding: paragliding sky flight sport
watercraft: boat ship water travel
ferries: ferry boat ship sea travel
sailing: sailing sailboat boat sea sport
ports and harbours: harbour port boat ship sea
cargo ships: cargo ship container sea
unmanned aerial vehicles: drone technology flying
travel: travel holiday
pedestrians: people walking street crowd city
people walking: people walking street crowd
walking: people walking
working people: work job people
markets: market shopping street people food
parades: parade celebration street people crowd
carnivals: carnival celebration costume people crowd
festivals: festival celebration people crowd
Christmas: christmas holiday lights winter
wedding ceremonies: wedding marriage celebration
flags: flag wind
cooking: cooking food kitchen chef
food preparation: cooking food kitchen chef
food: food meal eating
bread baking: bread baking bakery food kitchen
baking: baking cake food kitchen
coffee: coffee cafe drink cup
beverages: drink glass
wine: wine drink grapes
fruit: fruit food healthy
meat: meat food cooking grill
agriculture: farm farming field crops
agricultural machines: farm tractor field machine
tractors: tractor farm field machine
combine harvesters: harvest farm wheat field machine
harvesting: harvest farm field crops
irrigation sprinklers: sprinkler water farm garden
water wheels: water wheel mill river
windmills: windmill wind landscape
wind turbines: wind turbine renewable energy technology
renewable energy: solar wind energy technology
machines: machine industry factory
manufacturing: factory industry machine work
manufacturing processes: factory industry machine work
metalworking: metal welding factory work
glassblowing: glass craft art work
crafts: craft hands art work
tools: tool work
construction: construction building work crane
cranes: crane construction work
excavators: excavator digger construction work
computers: computer technology office laptop
microprocessors: chip computer technology electronics
smartphones: phone smartphone mobile technology
robots: robot technology machine
robotics: robot technology machine
3D printing: 3d printer technology machine
artificial intelligence: ai technology robot
virtual reality: vr headset technology game
laboratory equipment: laboratory science research technology
chemistry experiments: chemistry science experiment laboratory
chemical reactions: chemistry science experiment
microscopes: microscope science laboratory
clocks: clock time watch
pendulums: pendulum time physics
music boxes: music box vintage
fractal zoom: abstract background loop psychedelic
fractals created with Mandelbulber: abstract background 3d fractal
optics: light abstract science
concerts: concert music band stage crowd
music performances: music concert stage
street musicians: music busker street people
guitars: guitar music instrument
musical instruments: music instrument
drumming: drum music instrument
dance: dance dancing people
dance of India: dance dancing india culture
Bharatanatyam: dance dancing india culture
ceremonies: ceremony people culture
religious rituals: ritual religion culture temple
sports: sport game people
association football: football soccer sport ball game
basketball: basketball sport ball game
tennis: tennis sport ball game
volleyball: volleyball sport ball game
baseball: baseball sport ball game
cricket: cricket sport ball india
golf: golf sport ball
gymnastics: gymnastics sport fitness
yoga: yoga fitness exercise health
fitness: fitness gym exercise workout health
marathons: running marathon sport race people
athletics: running athletics sport race
swimming: swimming pool sport water
surfing: surfing surf waves sea sport
windsurfing: windsurfing surf sea sport
kayaking: kayak boat river sport
rowing: rowing boat sport water
skiing: ski skiing snow winter sport
ice skating: skating ice winter sport
figure skating: skating ice winter sport
ice hockey: hockey ice winter sport
skateboarding: skateboard sport street
climbing: climbing rock sport mountain
bouldering: climbing rock sport
hiking: hiking walking mountain travel nature
juggling: juggling circus performance
auto racing: racing car race sport
karting: karting racing car race
motocross: motocross motorbike racing sport
roller coasters: roller coaster amusement park fun
Ferris wheels: ferris wheel amusement park fun
amusement rides: amusement park ride fun
carousels: carousel amusement park fun
toys: toy kids play`
  .split("\n").map((l) => l.split(": "));

const only = process.argv.slice(2);
const wanted = only.length ? CATEGORIES.filter(([c]) => only.includes(c)) : CATEGORIES;
const lib = new Map((existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : []).map((i) => [i.id, i]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failed = [];
// Progress is kept outside src: every change there reloads a running dev site.
const PROGRESS = join(tmpdir(), "footage-library.partial.json");
const save = (to) => writeFileSync(to, `[\n${[...lib.values()].map((i) => JSON.stringify(i)).join(",\n")}\n]\n`);

/** The same request as a live search, but listing a category instead. */
function categoryUrl(name) {
  const u = new URL(buildRequest("commons", "video", "x", 1, {}).url);
  for (const k of [...u.searchParams.keys()]) if (k.startsWith("gsr")) u.searchParams.delete(k);
  u.searchParams.set("generator", "categorymembers");
  u.searchParams.set("gcmtitle", `Category:Videos of ${name}`);
  u.searchParams.set("gcmtype", "file");
  u.searchParams.set("gcmlimit", "50");
  return u;
}

for (const [name, words] of wanted) {
  const u = categoryUrl(name);
  let kept = 0;
  let missed = false;
  for (let page = 0; page < 3 && kept < ENOUGH && !missed; page++) {
    let raw = null;
    for (let i = 0; i < 4 && !raw; i++) {
      const res = await fetch(u, { headers: { "User-Agent": "Clipbench/1.0 (stock library)" } }).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (body && !body.error) raw = body;
      else await sleep(1000 * (1 + Math.min(120, Number(res?.headers.get("retry-after")) || 10)));
    }
    if (!raw) {
      missed = true;
      break;
    }
    for (const { provider, type, ...i } of normalizeResponse("commons", "video", raw).items) {
      if (kept >= PER_CATEGORY || i.durationSec < 3 || i.durationSec > 60 || Math.max(i.width, i.height) < 1280 || !i.thumb) continue;
      const topics = new Set([...(lib.get(i.id)?.topics.split(" ") ?? []), ...name.toLowerCase().split(" "), ...words.split(" ")]);
      lib.set(i.id, { ...i, topics: [...topics].join(" ") });
      kept++;
    }
    if (!raw.continue?.gcmcontinue) break;
    u.searchParams.set("gcmcontinue", raw.continue.gcmcontinue);
    await sleep(PACE_MS);
  }
  if (missed) failed.push(name);
  save(PROGRESS);
  console.log(`${name}: ${kept}`);
  await sleep(PACE_MS);
}
save(OUT);
console.log(`LIBRARY: ${lib.size} clips. Not fetched: ${failed.join(", ") || "none"}`);
