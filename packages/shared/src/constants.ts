export const PRODUCT_CATEGORIES = [
  "Ground Spices",
  "Whole Spices",
  "Dry Chilli",
  "Besan & Flours",
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const CATEGORY_META: ReadonlyArray<{
  category: ProductCategory;
  label: string;
  slug: string;
  imageClass: string;
}> = [
  {
    category: "Ground Spices",
    label: "Ground spices",
    slug: "ground-spices",
    imageClass: "c0",
  },
  {
    category: "Whole Spices",
    label: "Whole spices",
    slug: "whole-spices",
    imageClass: "c1",
  },
  {
    category: "Dry Chilli",
    label: "Dry chillies",
    slug: "dry-chillies",
    imageClass: "c2",
  },
  {
    category: "Besan & Flours",
    label: "Besan & flours",
    slug: "besan-flours",
    imageClass: "c3",
  },
];

export const CATEGORY_BY_SLUG: Record<string, ProductCategory> = {
  "ground-spices": "Ground Spices",
  "whole-spices": "Whole Spices",
  "dry-chillies": "Dry Chilli",
  "besan-flours": "Besan & Flours",
};

export const ORDER_STATUSES = [
  "Received",
  "Reviewing",
  "Priced",
  "Confirmed",
  "Dispatched",
  "Delivered",
  "Closed",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderStatusWithCancelled = OrderStatus | "Cancelled";

export const ENQUIRY_CATEGORIES = [
  "General",
  "Product information",
  "Retail",
  "Wholesale",
  "Distribution",
  "Delivery",
  "Quality documents",
] as const;
export type EnquiryCategory = (typeof ENQUIRY_CATEGORIES)[number];

export const ENQUIRY_SOURCES = ["Contact", "Distributor", "Wholesale"] as const;
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number];

export const ENQUIRY_STAGES = [
  "New",
  "Contacted",
  "Follow-up",
  "Converted",
  "Closed",
] as const;
export type EnquiryStage = (typeof ENQUIRY_STAGES)[number];

export const DELIVERY_ACTIONS = [
  "assign",
  "reassign",
  "accept",
  "reject",
  "dispatch",
  "out",
  "fail",
  "retry",
  "retryOut",
  "deliver",
  "requestException",
  "approveException",
  "denyException",
  "return",
  "receiveReturn",
  "renew",
] as const;
export type DeliveryAction = (typeof DELIVERY_ACTIONS)[number];

export const FAIL_REASONS = [
  "Recipient unavailable",
  "Address needs clarification",
  "Access restricted",
  "Partner delayed",
] as const;
export type FailReason = (typeof FAIL_REASONS)[number];

export const PAYMENT_KINDS = [
  "Collected",
  "Settled",
  "Refund approved",
  "Refunded",
] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const APPROVAL_ACTIONS = [
  "approveException",
  "Refunded",
  "Settled",
] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

export const UUID_V4_RE =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const INDIAN_PHONE_RE = /^[6-9]\d{9}$/;
export const INDIAN_PIN_RE = /^[1-9]\d{5}$/;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const EMAIL_RE = /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/;
export const DISPATCH_PHONE_RE = /^\+?[0-9]{7,15}$/;

export const HERO_SLIDES: ReadonlyArray<[string, string, string]> = [
  [
    "A touch of",
    "gold.",
    "Ground turmeric, chilli and cumin in 100 g, ₹10 and ₹20 packs.",
  ],
  [
    "A fragrant",
    "tadka.",
    "Whole cumin, fenugreek, fennel and mustard seeds for daily tempering.",
  ],
  [
    "Turn up",
    "the heat.",
    "Dry Chilli Teja, 5 kg Guntur chilli powder and 1 kg Maharaja Besan.",
  ],
];

export interface RecipeItem {
  id: number;
  name: string;
  meal: "Breakfast" | "Lunch" | "Dinner" | "Snacks";
  minutes: number;
  productIds: string[];
  ingredients: string[];
  steps: string[];
}

export const RECIPES: ReadonlyArray<RecipeItem> = [
  {
    id: 0,
    name: "Dal tadka",
    meal: "Dinner",
    minutes: 35,
    productIds: ["turmeric", "seeds", "teja-100g"],
    ingredients: [
      "0.75 cup red lentils",
      "2.5 cups water",
      "0.5 tsp turmeric",
      "1 tbsp ghee",
      "1 tsp cumin seeds",
      "1 dried chilli",
    ],
    steps: [
      "Rinse the lentils until the water runs clear.",
      "Simmer with water and turmeric for 20–25 minutes until soft. Season with salt.",
      "Warm the ghee, briefly toast the cumin and dried chilli, then pour over the dal.",
    ],
  },
  {
    id: 1,
    name: "Jeera aloo",
    meal: "Lunch",
    minutes: 25,
    productIds: ["seeds", "turmeric"],
    ingredients: [
      "3 potatoes",
      "1 tbsp oil",
      "1 tsp cumin seeds",
      "0.5 tsp turmeric",
    ],
    steps: [
      "Boil the potatoes until tender. Cool, peel and cube.",
      "Heat the oil and let the cumin crackle. Stir in turmeric.",
      "Toss in the potatoes with salt and cook until the edges turn crisp.",
    ],
  },
  {
    id: 2,
    name: "Cucumber raita",
    meal: "Lunch",
    minutes: 10,
    productIds: ["cumin"],
    ingredients: [
      "1 cucumber",
      "1 cup plain yoghurt",
      "0.5 tsp cumin powder",
      "1 tbsp mint leaves",
    ],
    steps: [
      "Grate the cucumber and gently squeeze out excess water.",
      "Whisk yoghurt with cumin and a pinch of salt.",
      "Fold in cucumber and chopped mint. Serve chilled.",
    ],
  },
  {
    id: 3,
    name: "Aloo pitika",
    meal: "Lunch",
    minutes: 25,
    productIds: ["teja-100g"],
    ingredients: [
      "3 potatoes",
      "1 tbsp mustard oil",
      "0.5 onion",
      "1 dried chilli",
      "1 tbsp coriander",
    ],
    steps: [
      "Boil potatoes until tender. Peel and mash while warm.",
      "Toast the dried chilli in a dry pan and crumble it.",
      "Mix with finely chopped onion, chilli, mustard oil, coriander and salt. Serve with rice.",
    ],
  },
  {
    id: 4,
    name: "Turmeric poha",
    meal: "Breakfast",
    minutes: 15,
    productIds: ["turmeric", "seeds"],
    ingredients: [
      "1.5 cups thick poha",
      "0.5 tsp turmeric",
      "1 tsp cumin seeds",
      "2 tbsp peanuts",
      "1 tbsp oil",
      "0.5 lemon",
    ],
    steps: [
      "Rinse the poha briefly and drain.",
      "Toast peanuts and cumin in hot oil. Stir in turmeric.",
      "Fold in poha, salt and a splash of water. Cover for 3 minutes and finish with lemon.",
    ],
  },
  {
    id: 5,
    name: "Besan chilla",
    meal: "Breakfast",
    minutes: 20,
    productIds: ["besan", "chilli", "cumin"],
    ingredients: [
      "1 cup gram flour",
      "0.75 cup water",
      "0.5 tsp chilli powder",
      "0.5 tsp cumin powder",
      "2 tsp oil",
    ],
    steps: [
      "Whisk flour with water, spices and salt into a smooth batter.",
      "Brush a hot pan with oil and spread a thin ladle of batter.",
      "Cook both sides until golden and cooked through. Repeat with the remaining batter.",
    ],
  },
  {
    id: 6,
    name: "Tomato tenga",
    meal: "Dinner",
    minutes: 35,
    productIds: ["turmeric", "teja-100g"],
    ingredients: [
      "3 tomatoes",
      "2 cups diced bottle gourd",
      "0.5 tsp turmeric",
      "1 dried chilli",
      "1 tbsp mustard oil",
      "2 cups water",
    ],
    steps: [
      "Warm the oil and briefly fry the dried chilli.",
      "Add chopped tomatoes, turmeric and salt. Cook down to a pulp.",
      "Stir in bottle gourd and water. Simmer until tender and serve with steamed rice.",
    ],
  },
  {
    id: 7,
    name: "Jeera rice",
    meal: "Dinner",
    minutes: 25,
    productIds: ["seeds"],
    ingredients: [
      "1 cup basmati rice",
      "1.75 cups water",
      "1.5 tsp cumin seeds",
      "1 tbsp ghee",
      "1 bay leaf",
    ],
    steps: [
      "Rinse rice well and drain.",
      "Heat ghee and toast the cumin seeds and bay leaf until fragrant. Stir in rice.",
      "Add water and salt. Cover and cook over low heat until tender, then rest for 5 minutes and fluff.",
    ],
  },
  {
    id: 8,
    name: "Kala chana chaat",
    meal: "Snacks",
    minutes: 10,
    productIds: ["cumin", "chilli"],
    ingredients: [
      "2 cups cooked black chickpeas",
      "1 tomato",
      "0.5 onion",
      "0.5 tsp cumin powder",
      "0.25 tsp chilli powder",
      "1 lemon",
    ],
    steps: [
      "Chop the onion and tomato finely.",
      "Toss with cooked chickpeas, spices and a pinch of salt.",
      "Squeeze over the lemon and serve immediately.",
    ],
  },
  {
    id: 9,
    name: "Paneer tikka",
    meal: "Snacks",
    minutes: 40,
    productIds: ["guntur", "cumin", "turmeric"],
    ingredients: [
      "250 g paneer",
      "3 tbsp thick yoghurt",
      "0.25 tsp Guntur chilli powder",
      "0.5 tsp cumin powder",
      "0.25 tsp turmeric",
      "1 tbsp oil",
    ],
    steps: [
      "Cube paneer. Whisk yoghurt with spices, salt and half the oil.",
      "Coat the cubes in the marinade and chill for 20 minutes.",
      "Heat remaining oil and sear the paneer on all sides until lightly charred.",
    ],
  },
  {
    id: 10,
    name: "Aloo bhaji",
    meal: "Breakfast",
    minutes: 20,
    productIds: ["teja-100g", "turmeric"],
    ingredients: [
      "3 potatoes",
      "1 dried chilli",
      "0.25 tsp turmeric",
      "1 tbsp oil",
    ],
    steps: [
      "Slice peeled potatoes into thin matchsticks and pat dry.",
      "Heat oil and briefly toast a piece of dried chilli, adjusting to taste.",
      "Add potatoes, turmeric and salt. Cook over medium heat, stirring until tender and crisp.",
    ],
  },
  {
    id: 11,
    name: "Golden milk",
    meal: "Breakfast",
    minutes: 10,
    productIds: ["turmeric"],
    ingredients: [
      "2 cups milk",
      "0.5 tsp turmeric",
      "1 tsp grated ginger",
      "1 tsp sugar",
    ],
    steps: [
      "Combine milk, ginger and turmeric in a small saucepan.",
      "Bring to a gentle simmer and stir for 5 minutes.",
      "Strain into cups and sweeten to taste.",
    ],
  },
];

export interface FlavourNote {
  title: string;
  heat: number;
  pair: string;
  tip: string;
  recipes: number[];
  detailIndex: number;
}

export const FLAVOUR_NOTES: Record<string, FlavourNote> = {
  turmeric: {
    title: "Golden & earthy",
    heat: 0,
    pair: "Rice, lentils and milk",
    tip: "Stir into the base of a curry for even colour.",
    recipes: [0, 4, 11],
    detailIndex: 2,
  },
  seeds: {
    title: "Nutty & warm",
    heat: 0,
    pair: "Potatoes, rice and lentils",
    tip: "Toast in hot ghee until the seeds crackle.",
    recipes: [1, 7, 0],
    detailIndex: 1,
  },
  cumin: {
    title: "Toasty & fragrant",
    heat: 0,
    pair: "Yoghurt, chickpeas and paneer",
    tip: "Sprinkle over cool dishes just before serving.",
    recipes: [2, 8, 9],
    detailIndex: 1,
  },
  methi: {
    title: "Nutty & savoury",
    heat: 0,
    pair: "Pickles, kadhi and vegetable curries",
    tip: "Briefly warm whole fenugreek seeds without scorching.",
    recipes: [0, 1, 6],
    detailIndex: 1,
  },
  mouri: {
    title: "Sweet & aromatic",
    heat: 0,
    pair: "Curries, fish dishes and breads",
    tip: "Crush lightly or temper whole for a bright finish.",
    recipes: [7, 6, 1],
    detailIndex: 1,
  },
  sasya: {
    title: "Sharp & crackling",
    heat: 1,
    pair: "Dal, potatoes and pickles",
    tip: "Drop into hot oil and cover until the seeds pop.",
    recipes: [1, 3, 6],
    detailIndex: 1,
  },
  chilli: {
    title: "Bright & warming",
    heat: 3,
    pair: "Gram flour, chickpeas and potatoes",
    tip: "Stir into moist ingredients to avoid scorching.",
    recipes: [5, 8, 10],
    detailIndex: 0,
  },
  guntur: {
    title: "Bold & fiery",
    heat: 5,
    pair: "Paneer and tomato gravies",
    tip: "Start with a pinch and adjust after tasting.",
    recipes: [9, 5, 8],
    detailIndex: 0,
  },
  teja: {
    title: "Sharp & smoky",
    heat: 4,
    pair: "Dal, potatoes and masala blends",
    tip: "Toast whole or break into hot oil for vibrant heat.",
    recipes: [0, 3, 6],
    detailIndex: 0,
  },
  besan: {
    title: "Warm & nutty",
    heat: 0,
    pair: "Pakoras, chilla and kadhi",
    tip: "Whisk gradually with water for a smooth, lump-free batter.",
    recipes: [5, 8, 10],
    detailIndex: 2,
  },
};
