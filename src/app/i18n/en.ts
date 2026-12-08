import type { CharmId, EyesId, KeyId, PatternId, SceneId, SpeciesId } from '../../contract';
import type { ColourName } from '../colours';
import type { StampId } from '../progress';

type Tier = Record<'low' | 'mid' | 'high', string>;

interface Shape {
  keys: Record<KeyId, string>;
  sections: Record<'monster' | 'colour' | 'accent' | 'pattern' | 'eyes' | 'scene' | 'charms', string>;
  species: Record<SpeciesId, string>;
  patterns: Record<PatternId, string>;
  eyes: Record<EyesId, string>;
  scenes: Record<SceneId, string>;
  charms: Record<CharmId, string>;
  colours: Record<ColourName, string>;
  ui: Record<'language' | 'languageButton' | 'done' | 'toy' | 'toyKeys' | 'pressHint', string>;
  ring: Record<'title' | 'hint' | 'slot' | 'slotEmpty' | 'takeOff', string>;
  photo: Record<'title' | 'alt' | 'save' | 'share' | 'done' | 'shareTitle', string>;
  level: Record<'word' | 'n' | 'badge' | 'badgeMax' | 'locked' | 'new' | 'up' | 'unlocked' | 'top' | 'close' | 'show', string>;
  stats: Record<
    'title' | 'next' | 'nextBrings' | 'toNext' | 'maxed' | 'needs' | 'together' | 'day' | 'egg' | 'run' | 'bestRun'
    | 'meals' | 'washes' | 'games' | 'photos' | 'stamps' | 'earned' | 'notYet' | 'count', string>;
  needs: Record<'food' | 'joy' | 'energy' | 'clean', string>;
  needStates: Record<'food' | 'joy' | 'energy' | 'clean', Tier>;
  stampNames: Record<StampId, string>;
  stampHow: Record<StampId, string>;
}

export const en = {
  keys: {
    feed: 'Feed', treat: 'Treat', wash: 'Wash', sleep: 'Sleep',
    play: 'Play', bubbles: 'Bubbles', dance: 'Dance', trick: 'Trick',
    monster: 'Monster', scene: 'Scene', charms: 'Charms', photo: 'Photo',
  },
  sections: {
    monster: 'Monster', colour: 'Color', accent: 'Accent', pattern: 'Pattern',
    eyes: 'Eyes', scene: 'Scene', charms: 'Charms',
  },
  species: {
    tumblenub: 'Tumblenub', puddlop: 'Puddlop', sprig: 'Sprig', fuzzle: 'Fuzzle',
    cragling: 'Cragling', shroomp: 'Shroomp', unibean: 'Unibean', nimbo: 'Nimbo',
  },
  patterns: { plain: 'Plain', belly: 'Belly', spots: 'Spots', stripes: 'Stripes' },
  eyes: { round: 'Round', sparkle: 'Sparkle', sleepy: 'Sleepy', dot: 'Dot' },
  scenes: {
    meadow: 'Hilltop meadow', toadstools: 'Toadstool wood', cove: 'Sandy cove',
    cavern: 'Crystal cavern', canyon: 'Desert canyon', playroom: 'Playroom',
  },
  charms: {
    strawberry: 'Strawberry', heart: 'Heart', mushroom: 'Mushroom', clover: 'Clover',
    gem: 'Gem', dice: 'Dice', key: 'Key', donut: 'Donut',
    rainbow: 'Rainbow', duck: 'Rubber duck', shell: 'Shell', tumblenub: 'Tumblenub',
  },
  colours: {
    red: 'Poppy red', salmon: 'Salmon', peach: 'Peach', mustard: 'Mustard', moss: 'Moss',
    teal: 'Teal', blue: 'Blue', slate: 'Slate', lavender: 'Lavender', violet: 'Violet',
    cream: 'Cream', white: 'White', coral: 'Coral', pink: 'Pink', leaf: 'Leaf green',
    mint: 'Mint', sky: 'Sky blue', lilac: 'Lilac', plum: 'Plum',
  },
  ui: {
    language: 'Language',
    languageButton: 'Language: {name}',
    done: 'Done',
    toy: 'Pocketling, a pocket toy with a little monster living on its screen',
    toyKeys: 'Keys on the toy',
    pressHint: 'Enter to press',
  },
  ring: {
    title: 'On the ring',
    hint: 'Tap a charm to clip it on. Tap it again to take it off.',
    slot: 'Slot {n}: {name}',
    slotEmpty: 'Slot {n}: empty',
    takeOff: 'Take off {name}',
  },
  photo: {
    title: 'Your photo',
    alt: 'Your monster, photographed on the toy’s screen',
    save: 'Save',
    share: 'Share',
    done: 'Done',
    shareTitle: 'My Pocketling',
  },
  level: {
    word: 'Level',
    n: 'Level {n}',
    badge: 'Level {n}, {p}% of the way to level {next}. Open the friendship card',
    badgeMax: 'Level {n}, the top level. Open the friendship card',
    locked: 'Opens at level {n}',
    new: 'New',
    up: 'Level {n}!',
    unlocked: 'Unlocked: {name}',
    top: 'Top level. Friends for life.',
    close: 'Close',
    show: 'Show me',
  },
  stats: {
    title: 'Friendship',
    next: 'Next level',
    nextBrings: 'Level {n} brings',
    toNext: '{have} of {need} friendship points',
    maxed: 'Top level reached',
    needs: 'Needs',
    together: 'Together',
    day: 'Day',
    egg: 'Still an egg',
    run: 'Days in a row',
    bestRun: 'Best run',
    meals: 'Meals',
    washes: 'Washes',
    games: 'Games',
    photos: 'Photos',
    stamps: 'Stamps',
    earned: 'Earned {date}',
    notYet: 'Not yet earned',
    count: '{n} of {total}',
  },
  needs: { food: 'Food', joy: 'Joy', energy: 'Energy', clean: 'Clean' },
  needStates: {
    food: { low: 'Hungry', mid: 'Peckish', high: 'Full' },
    joy: { low: 'Glum', mid: 'Content', high: 'Happy' },
    energy: { low: 'Tired', mid: 'Awake', high: 'Lively' },
    clean: { low: 'Grubby', mid: 'Tidy', high: 'Spotless' },
  },
  stampNames: {
    firstMeal: 'First meal', firstBath: 'First bath', firstNight: 'Sweet dreams', ballGames: 'Good sport',
    happyFeet: 'Happy feet', showOff: 'Show-off', fullHouse: 'Busy day', photoAlbum: 'Photo album',
    bestFriends: 'Best friends', threeDays: 'Three in a row', oneWeek: 'A week together', collector: 'Collector',
    explorer: 'Explorer', wholeFamily: 'Whole family', level10: 'Level 10', level20: 'Level 20',
  },
  stampHow: {
    firstMeal: 'Feed it a meal it eats.', firstBath: 'Give it a wash.', firstNight: 'Let it sleep for half an hour.',
    ballGames: 'Play ten ball games.', happyFeet: 'Dance ten times.', showOff: 'Do ten tricks.',
    fullHouse: 'Use all eight care and play keys in one day.', photoAlbum: 'Take five photos.',
    bestFriends: 'Give it a hundred rubs.', threeDays: 'Visit three days in a row.', oneWeek: 'Reach day seven.',
    collector: 'Hang six different charms.', explorer: 'Visit every scene.', wholeFamily: 'Try every monster.',
    level10: 'Reach level 10.', level20: 'Reach level 20.',
  },
} satisfies Shape;

export type Dict = typeof en;
