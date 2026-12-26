// The 20 proteinogenic amino acids and what the trainer asks about them.
// Names and all other text are in messages/<locale>.yml. The structures are
// checked against reference formulas by src/views/amino-acids/amino-acids.test.mjs.

/**
 * @typedef {'nonpolar' | 'aromatic' | 'polar' | 'basic' | 'acidic'} SideChainClass
 * @typedef {'essential' | 'conditional' | 'nonessential'} Essentiality
 * @typedef {'glucogenic' | 'ketogenic' | 'both'} Fate
 * @typedef {[element: string, parent: number, angle: number, order?: number]} Step
 *   an atom one bond from an earlier atom, in the direction `angle` (degrees, counter-clockwise from east)
 * @typedef {{ ring: number, at: number, toward: number, elements: string, double?: number[] }
 *   | { ring: number, edge: [number, number], awayFrom: number, elements: string, double?: number[] }} Ring
 *   a regular ring. `at`: one corner is that atom, and the centre lies in the direction `toward`.
 *   `edge`: fused onto the bond between two atoms, on the side away from a third.
 *   `elements` names the new atoms in the order around the ring; `double` lists ring bonds
 *   that are double, counted from the first corner (0 joins corners 0 and 1).
 * @typedef {(Step | Ring)[]} Layout
 * @typedef {{
 *   id: string, letter: string, wikidata: string, group: number, cls: SideChainClass,
 *   essential: Essentiality, fate: Fate, formula: string, smiles: string,
 *   skeletal: Layout, fischer: Layout,
 * }} AminoAcid
 */

// Every layout starts with the backbone, in this order: the α carbon (0), the
// carboxyl carbon (1), its two oxygens (2, 3) and the amino nitrogen (4).
// Side-chain atoms follow from 5. Proline's ring closes back onto the nitrogen.
/** @type {Layout} */
const SKELETAL = [['C', -1, 0], ['C', 0, 30], ['O', 1, 90, 2], ['O', 1, -30], ['N', 0, -90]];
/** @type {Layout} */
const FISCHER = [['C', -1, 0], ['C', 0, 90], ['O', 1, 135, 2], ['O', 1, 45], ['N', 0, 180]];

/** A side chain in both drawings. @param {Layout} skeletal @param {Layout} fischer */
const both = (skeletal, fischer) => ({ skeletal: [...SKELETAL, ...skeletal], fischer: [...FISCHER, ...fischer] });

// Zigzag for skeletal formulas: bonds alternate between 150° and 210°.
// Straight down for the Fischer-style formulas, branching to both sides.
const benzene = (/** @type {number} */ toward) => /** @type {Ring} */ ({ ring: 6, at: 6, toward, elements: 'CCCCC', double: [0, 2, 4] });

/** @type {AminoAcid[]} */
export const AMINO_ACIDS = [
  { id: 'Gly', letter: 'G', wikidata: 'Q620730', group: 0, cls: 'nonpolar', essential: 'conditional', fate: 'glucogenic',
    formula: 'C2H5NO2', smiles: 'NCC(=O)O', ...both([], []) },
  { id: 'Ala', letter: 'A', wikidata: 'Q218642', group: 0, cls: 'nonpolar', essential: 'nonessential', fate: 'glucogenic',
    formula: 'C3H7NO2', smiles: 'CC(N)C(=O)O', ...both([['C', 0, 150]], [['C', 0, 270]]) },
  { id: 'Val', letter: 'V', wikidata: 'Q483752', group: 0, cls: 'nonpolar', essential: 'essential', fate: 'glucogenic',
    formula: 'C5H11NO2', smiles: 'CC(C)C(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 5, 90]], [['C', 0, 270], ['C', 5, 225], ['C', 5, 315]]) },
  { id: 'Leu', letter: 'L', wikidata: 'Q483745', group: 0, cls: 'nonpolar', essential: 'essential', fate: 'ketogenic',
    formula: 'C6H13NO2', smiles: 'CC(C)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 6, 150], ['C', 6, 270]], [['C', 0, 270], ['C', 5, 270], ['C', 6, 225], ['C', 6, 315]]) },
  { id: 'Ile', letter: 'I', wikidata: 'Q484940', group: 0, cls: 'nonpolar', essential: 'essential', fate: 'both',
    formula: 'C6H13NO2', smiles: 'CCC(C)C(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 90], ['C', 5, 210], ['C', 7, 150]], [['C', 0, 270], ['C', 5, 180], ['C', 5, 270], ['C', 7, 270]]) },

  { id: 'Ser', letter: 'S', wikidata: 'Q183290', group: 1, cls: 'polar', essential: 'nonessential', fate: 'glucogenic',
    formula: 'C3H7NO3', smiles: 'OCC(N)C(=O)O', ...both([['C', 0, 150], ['O', 5, 210]], [['C', 0, 270], ['O', 5, 270]]) },
  { id: 'Thr', letter: 'T', wikidata: 'Q186521', group: 1, cls: 'polar', essential: 'essential', fate: 'both',
    formula: 'C4H9NO3', smiles: 'CC(O)C(N)C(=O)O',
    ...both([['C', 0, 150], ['O', 5, 90], ['C', 5, 210]], [['C', 0, 270], ['O', 5, 180], ['C', 5, 270]]) },
  { id: 'Cys', letter: 'C', wikidata: 'Q186474', group: 1, cls: 'polar', essential: 'conditional', fate: 'glucogenic',
    formula: 'C3H7NO2S', smiles: 'SCC(N)C(=O)O', ...both([['C', 0, 150], ['S', 5, 210]], [['C', 0, 270], ['S', 5, 270]]) },
  { id: 'Met', letter: 'M', wikidata: 'Q180341', group: 1, cls: 'nonpolar', essential: 'essential', fate: 'glucogenic',
    formula: 'C5H11NO2S', smiles: 'CSCCC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['S', 6, 150], ['C', 7, 210]], [['C', 0, 270], ['C', 5, 270], ['S', 6, 270], ['C', 7, 270]]) },

  { id: 'Asp', letter: 'D', wikidata: 'Q178450', group: 2, cls: 'acidic', essential: 'nonessential', fate: 'glucogenic',
    formula: 'C4H7NO4', smiles: 'OC(=O)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['O', 6, 270, 2], ['O', 6, 150]], [['C', 0, 270], ['C', 5, 270], ['O', 6, 225, 2], ['O', 6, 315]]) },
  { id: 'Glu', letter: 'E', wikidata: 'Q181136', group: 2, cls: 'acidic', essential: 'nonessential', fate: 'glucogenic',
    formula: 'C5H9NO4', smiles: 'OC(=O)CCC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 6, 150], ['O', 7, 90, 2], ['O', 7, 210]],
      [['C', 0, 270], ['C', 5, 270], ['C', 6, 270], ['O', 7, 225, 2], ['O', 7, 315]]) },
  { id: 'Asn', letter: 'N', wikidata: 'Q185906', group: 2, cls: 'polar', essential: 'nonessential', fate: 'glucogenic',
    formula: 'C4H8N2O3', smiles: 'NC(=O)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['O', 6, 270, 2], ['N', 6, 150]], [['C', 0, 270], ['C', 5, 270], ['O', 6, 225, 2], ['N', 6, 315]]) },
  { id: 'Gln', letter: 'Q', wikidata: 'Q181619', group: 2, cls: 'polar', essential: 'conditional', fate: 'glucogenic',
    formula: 'C5H10N2O3', smiles: 'NC(=O)CCC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 6, 150], ['O', 7, 90, 2], ['N', 7, 210]],
      [['C', 0, 270], ['C', 5, 270], ['C', 6, 270], ['O', 7, 225, 2], ['N', 7, 315]]) },

  { id: 'Lys', letter: 'K', wikidata: 'Q178430', group: 3, cls: 'basic', essential: 'essential', fate: 'ketogenic',
    formula: 'C6H14N2O2', smiles: 'NCCCCC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 6, 150], ['C', 7, 210], ['N', 8, 150]],
      [['C', 0, 270], ['C', 5, 270], ['C', 6, 270], ['C', 7, 270], ['N', 8, 270]]) },
  { id: 'Arg', letter: 'R', wikidata: 'Q173670', group: 3, cls: 'basic', essential: 'conditional', fate: 'glucogenic',
    formula: 'C6H14N4O2', smiles: 'NC(=N)NCCCC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], ['C', 6, 150], ['N', 7, 210], ['C', 8, 150], ['N', 9, 90, 2], ['N', 9, 210]],
      [['C', 0, 270], ['C', 5, 270], ['C', 6, 270], ['N', 7, 270], ['C', 8, 270], ['N', 9, 225, 2], ['N', 9, 315]]) },
  // The imidazole ring from its carbon: C=C, C–NH, NH–C, C=N, N–C.
  { id: 'His', letter: 'H', wikidata: 'Q485277', group: 3, cls: 'basic', essential: 'essential', fate: 'glucogenic',
    formula: 'C6H9N3O2', smiles: 'C1=C(NC=N1)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], { ring: 5, at: 6, toward: 210, elements: 'NCNC', double: [2, 4] }],
      [['C', 0, 270], ['C', 5, 270], { ring: 5, at: 6, toward: 270, elements: 'NCNC', double: [2, 4] }]) },

  { id: 'Phe', letter: 'F', wikidata: 'Q170545', group: 4, cls: 'aromatic', essential: 'essential', fate: 'both',
    formula: 'C9H11NO2', smiles: 'C1=CC=C(C=C1)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], benzene(210)], [['C', 0, 270], ['C', 5, 270], benzene(270)]) },
  { id: 'Tyr', letter: 'Y', wikidata: 'Q188017', group: 4, cls: 'aromatic', essential: 'conditional', fate: 'both',
    formula: 'C9H11NO3', smiles: 'OC1=CC=C(C=C1)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], benzene(210), ['O', 9, 210]], [['C', 0, 270], ['C', 5, 270], benzene(270), ['O', 9, 270]]) },
  // Indole: the five-ring from its carbon (C=C, C–NH, NH–C, C=C shared, C–C), then the benzene ring fused on the shared bond.
  { id: 'Trp', letter: 'W', wikidata: 'Q181003', group: 4, cls: 'aromatic', essential: 'essential', fate: 'both',
    formula: 'C11H12N2O2', smiles: 'C1=CC=C2C(=C1)C(=CN2)CC(N)C(=O)O',
    ...both([['C', 0, 150], ['C', 5, 210], { ring: 5, at: 6, toward: 210, elements: 'CNCC', double: [0, 3] },
      { ring: 6, edge: [9, 10], awayFrom: 6, elements: 'CCCC', double: [2, 4] }],
    [['C', 0, 270], ['C', 5, 270], { ring: 5, at: 6, toward: 270, elements: 'CNCC', double: [0, 3] },
      { ring: 6, edge: [9, 10], awayFrom: 6, elements: 'CCCC', double: [2, 4] }]) },
  { id: 'Pro', letter: 'P', wikidata: 'Q484583', group: 4, cls: 'nonpolar', essential: 'conditional', fate: 'glucogenic',
    formula: 'C5H9NO2', smiles: 'C1CC(NC1)C(=O)O',
    ...both([{ ring: 5, edge: [0, 4], awayFrom: 1, elements: 'CCC' }], [{ ring: 5, edge: [0, 4], awayFrom: 1, elements: 'CCC' }]) },
];

/** @type {Map<string, AminoAcid>} */
export const BY_ID = new Map(AMINO_ACIDS.map(acid => [acid.id, acid]));

/** The order amino acids are introduced in: small groups that share a side-chain logic. */
export const GROUPS = [0, 1, 2, 3, 4].map(group => AMINO_ACIDS.filter(acid => acid.group === group).map(acid => acid.id));

export const CLASSES = /** @type {SideChainClass[]} */ (['nonpolar', 'aromatic', 'polar', 'basic', 'acidic']);
export const FATES = /** @type {Fate[]} */ (['glucogenic', 'ketogenic', 'both']);

/**
 * How essentiality is taught. Three groups by default; with two, the
 * conditionally essential amino acids count as nonessential.
 * @param {AminoAcid} acid @param {'three' | 'two'} scheme @returns {Essentiality}
 */
export const essentiality = (acid, scheme) => (scheme === 'two' && acid.essential === 'conditional' ? 'nonessential' : acid.essential);
/** @param {'three' | 'two'} scheme @returns {Essentiality[]} */
export const essentialityGroups = scheme => (scheme === 'two' ? ['essential', 'nonessential'] : ['essential', 'conditional', 'nonessential']);

/**
 * Pairs that are easy to confuse, used as wrong options before any others.
 * @type {Record<string, string[]>}
 */
export const CONFUSABLE = {
  Gln: ['Glu', 'Asn'], Glu: ['Gln', 'Asp'], Asn: ['Asp', 'Gln'], Asp: ['Asn', 'Glu'],
  Leu: ['Ile', 'Val'], Ile: ['Leu', 'Val'], Val: ['Leu', 'Ile'], Phe: ['Tyr', 'Trp'], Tyr: ['Phe', 'Thr', 'Trp'],
  Trp: ['Tyr', 'Thr', 'Phe'], Thr: ['Ser', 'Tyr', 'Trp'], Ser: ['Thr', 'Cys'], Cys: ['Ser', 'Met'], Met: ['Cys', 'Lys'],
  Lys: ['Leu', 'Arg'], Arg: ['Lys', 'Ala'], Ala: ['Gly', 'Arg'], Gly: ['Ala', 'Glu'], His: ['Pro', 'Trp'], Pro: ['His', 'Phe'],
};

/**
 * Nutrition facts with one amino acid as the answer. The question and the
 * note shown after it are messages `fact.<id>` and `fact.<id>.note`.
 * `avoid` names amino acids that are half right, so they are never offered.
 * @type {{ id: string, answer: string, avoid?: string[] }[]}
 */
export const FACTS = [
  { id: 'serotonin', answer: 'Trp' },
  { id: 'niacin', answer: 'Trp' },
  { id: 'catecholamines', answer: 'Tyr', avoid: ['Phe'] },
  { id: 'thyroid', answer: 'Tyr', avoid: ['Phe'] },
  { id: 'histamine', answer: 'His' },
  { id: 'pku', answer: 'Phe' },
  { id: 'gaba', answer: 'Glu', avoid: ['Gln'] },
  { id: 'nitricOxide', answer: 'Arg' },
  { id: 'cereals', answer: 'Lys' },
  { id: 'legumes', answer: 'Met', avoid: ['Cys'] },
  { id: 'startCodon', answer: 'Met' },
  { id: 'collagen', answer: 'Gly' },
];

/**
 * Groups asked as "which of these belongs": messages `set.<id>`.
 * @type {{ id: string, members: string[] }[]}
 */
export const SETS = [
  { id: 'bcaa', members: ['Val', 'Leu', 'Ile'] },
  { id: 'sulfur', members: ['Met', 'Cys'] },
  { id: 'ketogenicOnly', members: ['Leu', 'Lys'] },
];
