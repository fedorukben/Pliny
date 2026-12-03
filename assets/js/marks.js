// Personal marks: a traced coin face on a coloured roundel, like Pliny's own seal. Faces carry no names.
export const FACES = [1, 2, 3, 4, 5, 6, 7, 8];
// Never aubergine: that colour is Pliny's.
export const GROUNDS = [
  { k: "pompeii", name: "Pompeian red", c: "#8C2B22" }, { k: "lapis", name: "Lapis", c: "#22406B" },
  { k: "verdigris", name: "Verdigris", c: "#2F6B5E" }, { k: "ochre", name: "Ochre", c: "#8A5D1E" },
  { k: "slate", name: "Slate", c: "#3B4652" }, { k: "umber", name: "Umber", c: "#5A3B26" },
];
export const groundColour = k => (GROUNDS.find(g => g.k === k) || GROUNDS[0]).c;
export const faceSrc = n => `/assets/img/faces/face-${n}.svg`;
