// What an exercise is about and how to do it, with an example worked through.
// Every calculation has one, shown before its first question; a card has one
// where its sentence cannot say enough, on offer once the card is revealed.
// The markup is that of text.mjs; a line break starts a new paragraph.

/** @type {Record<string, { de: string, en: string }>} */
export const explanations = {
  // Remainders
  'calc.reduce': {
    de: '$a mod n$ ist der Rest, der bleibt, wenn man $a$ durch $n$ teilt.\nBeispiel: In $17$ passt die $5$ dreimal, das sind $15$. Es bleiben $2$, also $17 mod 5 = 2$.',
    en: '$a mod n$ is the remainder left when $a$ is divided by $n$.\nExample: $5$ fits into $17$ three times, which makes $15$. That leaves $2$, so $17 mod 5 = 2$.' },
  'calc.reduce-large': {
    de: 'Ziehe zuerst ein großes, bequemes Vielfaches ab, dann den Rest wie gewohnt.\nBeispiel: $100 mod 7$. Zieht man $70$ ab, bleiben $30$. Davon $28$ abgezogen, bleiben $2$.',
    en: 'Take away a large, easy multiple first, then finish as usual.\nExample: $100 mod 7$. Taking away $70$ leaves $30$. Taking away $28$ leaves $2$.' },
  'calc.negative': {
    de: 'Der Rest ist nie negativ. Addiere $n$ so oft, bis das Ergebnis zwischen $0$ und $n − 1$ liegt.\nBeispiel: $(−8) mod 5$. Es ist $−8 + 5 = −3$ und $−3 + 5 = 2$, also ist der Rest $2$.',
    en: 'A remainder is never negative. Add $n$ until the result lies between $0$ and $n − 1$.\nExample: $(−8) mod 5$. We get $−8 + 5 = −3$ and $−3 + 5 = 2$, so the remainder is $2$.' },
  'calc.add': {
    de: 'Addiere zuerst, dann nimm den Rest.\nBeispiel: $(9 + 8) mod 5$. Es ist $9 + 8 = 17$, und $17 mod 5 = 2$.',
    en: 'Add first, then take the remainder.\nExample: $(9 + 8) mod 5$. We get $9 + 8 = 17$, and $17 mod 5 = 2$.' },
  'calc.subtract': {
    de: 'Subtrahiere zuerst. Ist das Ergebnis negativ, addiere $n$, bis es zwischen $0$ und $n − 1$ liegt.\nBeispiel: $(3 − 7) mod 5$. Es ist $3 − 7 = −4$ und $−4 + 5 = 1$.',
    en: 'Subtract first. If the result is negative, add $n$ until it lies between $0$ and $n − 1$.\nExample: $(3 − 7) mod 5$. We get $3 − 7 = −4$ and $−4 + 5 = 1$.' },
  'calc.multiply': {
    de: 'Multipliziere zuerst, dann nimm den Rest.\nBeispiel: $(4 · 6) mod 7$. Es ist $4 · 6 = 24$, und $24 = 3 · 7 + 3$, also $3$.',
    en: 'Multiply first, then take the remainder.\nExample: $(4 · 6) mod 7$. We get $4 · 6 = 24$, and $24 = 3 · 7 + 3$, so $3$.' },
  'calc.reduce-first': {
    de: 'Vor dem Multiplizieren darf man jede Zahl durch ihren Rest ersetzen. Das Ergebnis bleibt gleich, die Zahlen werden klein.\nBeispiel: $(23 · 16) mod 7$. Es ist $23 ≡ 2$ und $16 ≡ 2$, also $2 · 2 = 4$.',
    en: 'Before multiplying, you may replace each number with its remainder. The result stays the same and the numbers get small.\nExample: $(23 · 16) mod 7$. We have $23 ≡ 2$ and $16 ≡ 2$, so $2 · 2 = 4$.' },
  'calc.near-modulus': {
    de: 'Zahlen knapp unter $n$ ersetzt man durch kleine negative Zahlen: $n − 2 ≡ −2$.\nBeispiel: $(28 · 27) mod 30$. Es ist $28 ≡ −2$ und $27 ≡ −3$, also $(−2) · (−3) = 6$.',
    en: 'Replace numbers just below $n$ with small negative ones: $n − 2 ≡ −2$.\nExample: $(28 · 27) mod 30$. We have $28 ≡ −2$ and $27 ≡ −3$, so $(−2) · (−3) = 6$.' },
  'calc.congruent': {
    de: 'Zwei Zahlen sind kongruent modulo $n$, wenn sie denselben Rest haben. Dann ist ihr Abstand ein Vielfaches von $n$.\nBeispiel: $17 ≡ 2 mod 5$, denn $17 − 2 = 15 = 3 · 5$.',
    en: 'Two numbers are congruent modulo $n$ if they have the same remainder. Their distance is then a multiple of $n$.\nExample: $17 ≡ 2 mod 5$, because $17 − 2 = 15 = 3 · 5$.' },
  'calc.power': {
    de: 'Rechne die Potenz Schritt für Schritt und nimm zwischendurch den Rest, damit die Zahlen klein bleiben.\nBeispiel: $3^{4} mod 7$. Es ist $3^{2} = 9 ≡ 2$, also $3^{4} ≡ 2 · 2 = 4$.',
    en: 'Work out the power step by step and take remainders on the way to keep the numbers small.\nExample: $3^{4} mod 7$. We have $3^{2} = 9 ≡ 2$, so $3^{4} ≡ 2 · 2 = 4$.' },
  'calc.power-of-one': {
    de: 'Ersetze zuerst die Basis durch einen kleinen Rest. Ist er $1$, bleibt jede Potenz $1$. Ist er $−1$, entscheidet der Exponent: gerade gibt $1$, ungerade gibt $−1$, also $n − 1$.\nBeispiel: $9^{21} mod 5$. Es ist $9 ≡ −1$, und $21$ ist ungerade, also $−1 ≡ 4$.',
    en: 'First replace the base with a small remainder. If it is $1$, every power is $1$. If it is $−1$, the exponent decides: even gives $1$, odd gives $−1$, that is $n − 1$.\nExample: $9^{21} mod 5$. We have $9 ≡ −1$, and $21$ is odd, so $−1 ≡ 4$.' },
  'calc.power-cycle': {
    de: 'Suche einen kleinen Exponenten, bei dem $1$ herauskommt. Von da an wiederholen sich die Potenzen, und nur der Rest des Exponenten zählt.\nBeispiel: $2^{11} mod 7$. Es ist $2^{3} = 8 ≡ 1$ und $11 = 3 · 3 + 2$, also bleibt $2^{2} = 4$.',
    en: 'Look for a small exponent that gives $1$. From there the powers repeat, and only the remainder of the exponent counts.\nExample: $2^{11} mod 7$. We have $2^{3} = 8 ≡ 1$ and $11 = 3 · 3 + 2$, which leaves $2^{2} = 4$.' },

  // Greatest common divisors
  'calc.gcd': {
    de: 'Der größte gemeinsame Teiler, kurz ggT, ist die größte Zahl, durch die sich beide Zahlen ohne Rest teilen lassen.\nBeispiel: $ggT(12, 18)$. Durch $6$ lassen sich beide teilen: $12 = 2 · 6$ und $18 = 3 · 6$. Größer geht es nicht, denn $2$ und $3$ haben keinen gemeinsamen Teiler außer $1$.',
    en: 'The greatest common divisor, gcd for short, is the largest number that divides both numbers without a remainder.\nExample: $gcd(12, 18)$. Both can be divided by $6$: $12 = 2 · 6$ and $18 = 3 · 6$. Nothing larger works, because $2$ and $3$ share no divisor except $1$.' },
  'calc.gcd-step': {
    de: 'Der ggT ändert sich nicht, wenn man die größere Zahl durch ihren Rest bei der Division durch die kleinere ersetzt.\nBeispiel: $ggT(47, 20) = ggT(20, 7)$, denn $47 = 2 · 20 + 7$.',
    en: 'The gcd does not change when you replace the larger number with its remainder on division by the smaller one.\nExample: $gcd(47, 20) = gcd(20, 7)$, because $47 = 2 · 20 + 7$.' },
  'calc.gcd-euclid': {
    de: 'Ersetze immer wieder die größere Zahl durch den Rest, bis er $0$ ist. Die letzte Zahl davor ist der ggT.\nBeispiel: $ggT(42, 30) = ggT(30, 12) = ggT(12, 6) = 6$, denn $12$ geht durch $6$ auf.',
    en: 'Keep replacing the larger number with the remainder until that is $0$. The last number before it is the gcd.\nExample: $gcd(42, 30) = gcd(30, 12) = gcd(12, 6) = 6$, because $6$ divides $12$.' },

  // Inverses
  'calc.inverse-exists': {
    de: '$a$ hat ein Inverses modulo $n$, wenn $a$ und $n$ keinen gemeinsamen Teiler außer $1$ haben.\nBeispiel modulo $10$: $3$ hat eines, denn $ggT(3, 10) = 1$. $4$ hat keines, denn $ggT(4, 10) = 2$.',
    en: '$a$ has an inverse modulo $n$ if $a$ and $n$ share no divisor except $1$.\nExample modulo $10$: $3$ has one, because $gcd(3, 10) = 1$. $4$ has none, because $gcd(4, 10) = 2$.' },
  'calc.inverse': {
    de: 'Gesucht ist die Zahl, die mit $a$ multipliziert den Rest $1$ ergibt. Bei kleinem $n$ hilft Probieren.\nBeispiel: $3^{−1} mod 7$. Es ist $3 · 5 = 15 = 2 · 7 + 1$, also ist das Inverse $5$.',
    en: 'You are looking for the number that gives remainder $1$ when multiplied by $a$. For small $n$, just try.\nExample: $3^{−1} mod 7$. We have $3 · 5 = 15 = 2 · 7 + 1$, so the inverse is $5$.' },
  'calc.inverse-read': {
    de: 'Lässt $a · x$ bei der Division durch $n$ den Rest $1$, ist $x$ das Inverse von $a$.\nBeispiel: Aus $3 · 9 = 1 · 26 + 1$ liest man ab, dass $9$ das Inverse von $3$ modulo $26$ ist.',
    en: 'If $a · x$ leaves remainder $1$ when divided by $n$, then $x$ is the inverse of $a$.\nExample: $3 · 9 = 1 · 26 + 1$ shows that $9$ is the inverse of $3$ modulo $26$.' },
  'calc.inverse-extended': {
    de: 'Das Vielfache von $n$ zählt modulo $n$ nicht. Übrig bleibt der Faktor vor $a$, mit seinem Minuszeichen.\nBeispiel: Aus $26 − 5 · 5 = 1$ folgt $−5 · 5 ≡ 1 mod 26$. Das Inverse von $5$ ist also $−5 ≡ 26 − 5 = 21$.',
    en: 'The multiple of $n$ does not count modulo $n$. What is left is the factor of $a$, with its minus sign.\nExample: $26 − 5 · 5 = 1$ gives $−5 · 5 ≡ 1 mod 26$. So the inverse of $5$ is $−5 ≡ 26 − 5 = 21$.' },
  'calc.divide': {
    de: 'Durch $a$ teilen heißt modulo $n$: mit dem Inversen von $a$ multiplizieren.\nBeispiel: $(2 · 3^{−1}) mod 7$. Das Inverse von $3$ ist $5$, denn $3 · 5 = 15 ≡ 1$. Also $2 · 5 = 10 ≡ 3$.',
    en: 'Modulo $n$, dividing by $a$ means multiplying by the inverse of $a$.\nExample: $(2 · 3^{−1}) mod 7$. The inverse of $3$ is $5$, because $3 · 5 = 15 ≡ 1$. So $2 · 5 = 10 ≡ 3$.' },
  'calc.solve': {
    de: 'Multipliziere beide Seiten mit dem Inversen der Zahl vor $x$. Oder setze die Antworten ein und prüfe den Rest.\nBeispiel: $3 · x ≡ 2 mod 7$. Das Inverse von $3$ ist $5$, also $x ≡ 5 · 2 = 10 ≡ 3$. Probe: $3 · 3 = 9 ≡ 2$.',
    en: 'Multiply both sides by the inverse of the number in front of $x$. Or put the answers in and check the remainder.\nExample: $3 · x ≡ 2 mod 7$. The inverse of $3$ is $5$, so $x ≡ 5 · 2 = 10 ≡ 3$. Check: $3 · 3 = 9 ≡ 2$.' },

  // Letters and the Caesar cipher
  'calc.letter': {
    de: 'Um mit Buchstaben zu rechnen, nummeriert man sie, beginnend bei $0$.\nMerke dir Stützpunkte im Abstand von fünf und zähle von dort weiter: $E = 4$, $J = 9$, $O = 14$, $T = 19$, $Y = 24$.\nBeispiel: $Q$ kommt zwei nach $O$, also $14 + 2 = 16$.',
    en: 'To calculate with letters, number them, starting at $0$.\nRemember landmarks five apart and count on from there: $E = 4$, $J = 9$, $O = 14$, $T = 19$, $Y = 24$.\nExample: $Q$ comes two after $O$, so $14 + 2 = 16$.' },
  'calc.caesar-encrypt': {
    de: 'Die Caesar-Chiffre verschiebt jeden Buchstaben im Alphabet um den Schlüssel nach hinten. Nach $Z$ geht es bei $A$ weiter.\nBeispiel mit Schlüssel $3$: Aus $B$ wird $E$, aus $Y$ wird $B$.',
    en: 'The Caesar cipher moves every letter forward in the alphabet by the key. After $Z$ it goes on at $A$.\nExample with key $3$: $B$ becomes $E$, and $Y$ becomes $B$.' },
  'calc.caesar-decrypt': {
    de: 'Zum Entschlüsseln geht man um den Schlüssel zurück. Vor $A$ kommt wieder $Z$.\nBeispiel mit Schlüssel $3$: $E$ stand für $B$, und $B$ stand für $Y$.',
    en: 'To decrypt, go back by the key. Before $A$ comes $Z$ again.\nExample with key $3$: $E$ stood for $B$, and $B$ stood for $Y$.' },
  'calc.caesar-key': {
    de: 'Der Schlüssel ist der Abstand vom Klartextbuchstaben links zum verschlüsselten rechts, immer vorwärts gezählt. Wird die Differenz negativ, addiere $26$.\nBeispiel: Bei $X → C$ ist $2 − 23 = −21$, also ist der Schlüssel $−21 + 26 = 5$.',
    en: 'The key is the distance from the plaintext letter on the left to the encrypted one on the right, always counted forward. If the difference is negative, add $26$.\nExample: for $X → C$ we get $2 − 23 = −21$, so the key is $−21 + 26 = 5$.' },
  'calc.caesar-frequency': {
    de: 'In deutschen Texten ist $E$ am häufigsten. Der häufigste Buchstabe im verschlüsselten Text steht also wahrscheinlich für $E = 4$. Der Schlüssel ist der Abstand dazwischen.\nBeispiel: Ist $H = 7$ am häufigsten, ist der Schlüssel wohl $7 − 4 = 3$.',
    en: 'In English texts $E$ is the most common letter. So the most common letter in the ciphertext probably stands for $E = 4$. The key is the distance between them.\nExample: if $H = 7$ is the most common, the key is probably $7 − 4 = 3$.' },

  // The affine cipher
  'calc.affine-encrypt': {
    de: 'Die affine Chiffre rechnet $c ≡ a · m + b mod 26$: erst mal $a$, dann plus $b$, dann den Rest nehmen.\nBeispiel mit $a = 3$, $b = 10$, $m = 6$: $3 · 6 + 10 = 28 ≡ 2$.',
    en: 'The affine cipher computes $c ≡ a · m + b mod 26$: first times $a$, then plus $b$, then take the remainder.\nExample with $a = 3$, $b = 10$, $m = 6$: $3 · 6 + 10 = 28 ≡ 2$.' },
  'calc.affine-letter': {
    de: 'Mach aus dem Buchstaben eine Zahl, rechne $a · m + b mod 26$ und mach daraus wieder einen Buchstaben.\nBeispiel mit $a = 3$, $b = 2$: $E = 4$, $3 · 4 + 2 = 14$, also $O$.',
    en: 'Turn the letter into a number, compute $a · m + b mod 26$, and turn the result back into a letter.\nExample with $a = 3$, $b = 2$: $E = 4$, $3 · 4 + 2 = 14$, so $O$.' },
  'calc.affine-key-valid': {
    de: 'Zum Entschlüsseln braucht man das Inverse von $a$ modulo $26$. Das gibt es nur, wenn $ggT(a, 26) = 1$. Weil $26 = 2 · 13$, darf $a$ weder gerade noch $13$ sein.\nBeispiel: $9$ taugt, $8$ und $13$ nicht.',
    en: 'Decryption needs the inverse of $a$ modulo $26$. It exists only if $gcd(a, 26) = 1$. Because $26 = 2 · 13$, $a$ must be neither even nor $13$.\nExample: $9$ works, $8$ and $13$ do not.' },
  'calc.affine-decrypt': {
    de: 'Mach die Schritte rückwärts: erst $b$ abziehen, dann mit dem Inversen von $a$ multiplizieren.\nBeispiel mit $a = 3$, $b = 2$, $c = 14$ und $3^{−1} ≡ 9$: $9 · (14 − 2) = 108 ≡ 4$.',
    en: 'Undo the steps in reverse: first subtract $b$, then multiply by the inverse of $a$.\nExample with $a = 3$, $b = 2$, $c = 14$ and $3^{−1} ≡ 9$: $9 · (14 − 2) = 108 ≡ 4$.' },
  'calc.affine-find-b': {
    de: 'Der Buchstabe $A$ ist die $0$. In $c ≡ a · m + b$ fällt $a · 0$ weg, und übrig bleibt $b$. Der Buchstabe, zu dem $A$ wird, ist also $b$.\nBeispiel: Bei $A → D$ ist $b = 3$.',
    en: 'The letter $A$ is $0$. In $c ≡ a · m + b$ the part $a · 0$ vanishes and $b$ is left. So the letter that $A$ turns into is $b$.\nExample: for $A → D$ we have $b = 3$.' },
  'calc.affine-find-a': {
    de: '$m → c$ heißt hier: Die Zahl $m$ wird zu $c$ verschlüsselt. Aus $0$ wird $b$, aus $1$ wird $a + b$. Die Differenz ist $a$. Ist sie negativ, addiere $26$.\nBeispiel: Bei $0 → 20$ und $1 → 3$ ist $3 − 20 = −17 ≡ 9$, also $a = 9$.',
    en: 'Here $m → c$ means that the number $m$ is encrypted to $c$. $0$ becomes $b$, and $1$ becomes $a + b$. The difference is $a$. If it is negative, add $26$.\nExample: for $0 → 20$ and $1 → 3$ we get $3 − 20 = −17 ≡ 9$, so $a = 9$.' },
  'calc.affine-break': {
    de: 'Zwei Paare $m → c$ verraten den Schlüssel. Zieht man sie voneinander ab, fällt $b$ weg, und es bleibt: Abstand der $m$ mal $a$ gleich Abstand der $c$. Dann mit dem Inversen multiplizieren.\nBeispiel: $1 → 5$, $4 → 14$. Es ist $3 · a ≡ 14 − 5 = 9$. Mit $3^{−1} ≡ 9$ folgt $a ≡ 9 · 9 = 81 ≡ 3$.',
    en: 'Two pairs $m → c$ give the key away. Subtracting one from the other removes $b$ and leaves: distance of the $m$ times $a$ equals distance of the $c$. Then multiply by the inverse.\nExample: $1 → 5$, $4 → 14$. We get $3 · a ≡ 14 − 5 = 9$. With $3^{−1} ≡ 9$ it follows that $a ≡ 9 · 9 = 81 ≡ 3$.' },

  // Key spaces and availability
  'calc.key-count': {
    de: 'Ein Bit ist $0$ oder $1$. Jedes weitere Bit verdoppelt die Zahl der Möglichkeiten, bei $n$ Bit sind es $2^{n}$.\nBeispiel: Mit $3$ Bit gibt es $2 · 2 · 2 = 8$ Schlüssel, von $000$ bis $111$.',
    en: 'A bit is $0$ or $1$. Every further bit doubles the number of possibilities, so $n$ bits have $2^{n}$.\nExample: $3$ bits make $2 · 2 · 2 = 8$ keys, from $000$ to $111$.' },
  'calc.key-longer': {
    de: 'Ein Bit mehr heißt doppelt so viele Schlüssel, denn zu jedem alten Schlüssel gibt es nun zwei: einen mit $0$ und einen mit $1$ am Ende. Alle durchzuprobieren dauert also doppelt so lange.\nBeispiel: Dauern $40$ Bit eine Stunde, dann $41$ Bit $2$ Stunden, $42$ Bit $4$ Stunden und $43$ Bit $8$ Stunden. Es zählt nur, wie viele Bit dazukommen.',
    en: 'One more bit means twice as many keys, because every old key now comes in two versions: one ending in $0$ and one ending in $1$. So trying them all takes twice as long.\nExample: if $40$ bits take one hour, $41$ bits take $2$ hours, $42$ bits $4$ hours and $43$ bits $8$ hours. Only the number of added bits matters.' },
  'calc.security-level': {
    de: 'Wer alle Schlüssel durchprobiert, braucht höchstens so viele Versuche, wie es Schlüssel gibt. Schreibe die Zahl ungefähr als Zweierpotenz: Der Exponent ist das Sicherheitsniveau in Bit. Merke dir $1000 ≈ 2^{10}$.\nBeispiel: $8000 = 8 · 1000 ≈ 2^{3} · 2^{10} = 2^{13}$, also etwa $13$ Bit.',
    en: 'Trying every key takes at most as many attempts as there are keys. Write the number roughly as a power of two: the exponent is the security level in bits. Remember $1000 ≈ 2^{10}$.\nExample: $8000 = 8 · 1000 ≈ 2^{3} · 2^{10} = 2^{13}$, so about $13$ bits.' },
  'calc.availability': {
    de: 'Verfügbarkeit ist der Anteil der Zeit, in der das System läuft: Gesamtlaufzeit minus Ausfall, geteilt durch die Gesamtlaufzeit.\nBeispiel: Von $200$ Stunden fallen $10$ aus. Es bleiben $190$ von $200$, das sind $95 %$.',
    en: 'Availability is the share of time in which the system runs: total time minus downtime, divided by total time.\nExample: of $200$ hours, $10$ are lost. That leaves $190$ of $200$, which is $95 %$.' },

  // Cards
  'crypto.key-space': {
    de: 'Je größer der Schlüsselraum, desto länger dauert es, alle Schlüssel durchzuprobieren. Die Caesar-Chiffre hat nur $26$ Schlüssel, ein Verfahren mit $128$ Bit langen Schlüsseln dagegen $2^{128}$.',
    en: 'The larger the key space, the longer it takes to try every key. The Caesar cipher has only $26$ keys, while a cipher with keys of $128$ bits has $2^{128}$.' },
  'crypto.absolute': {
    de: 'Praktisch sicher heißt: Der Angriff wäre möglich, dauert aber mit aller verfügbaren Rechenleistung zu lange. Absolut sicher ist das One-Time-Pad: Ohne den Schlüssel ist jeder gleich lange Klartext gleich plausibel, da hilft auch kein Durchprobieren.',
    en: 'Practically secure means that an attack is possible but takes too long with all the computing power there is. The one-time pad is absolutely secure: without the key, every plaintext of the same length is equally plausible, so trying keys does not help either.' },
  'mod.class': {
    de: 'Beispiel modulo $5$: $2$, $7$, $12$ und $−3$ haben alle den Rest $2$ und liegen in derselben Restklasse.',
    en: 'Example modulo $5$: $2$, $7$, $12$ and $−3$ all have remainder $2$ and lie in the same residue class.' },
  'mod.classes': {
    de: 'Eine Restklasse fasst alle Zahlen mit demselben Rest zusammen. Modulo $3$ sind es drei: die Zahlen mit Rest $0$ ($0, 3, 6, …$), mit Rest $1$ ($1, 4, 7, …$) und mit Rest $2$ ($2, 5, 8, …$).',
    en: 'A residue class collects all numbers with the same remainder. Modulo $3$ there are three: the numbers with remainder $0$ ($0, 3, 6, …$), with remainder $1$ ($1, 4, 7, …$) and with remainder $2$ ($2, 5, 8, …$).' },
  'caesar.rule': {
    de: '$m$ steht für den Klartext (englisch message), $c$ für das Chiffrat (ciphertext) und $k$ für den Schlüssel (key). Beispiel mit $k = 3$: $Y = 24$, $24 + 3 = 27 ≡ 1$, also $B$.',
    en: '$m$ stands for the message, $c$ for the ciphertext and $k$ for the key. Example with $k = 3$: $Y = 24$, $24 + 3 = 27 ≡ 1$, so $B$.' },
  'caesar.keys': {
    de: 'Ein Schlüssel ist eine Verschiebung von $0$ bis $25$. Eine Verschiebung um $26$ wäre wieder dieselbe wie um $0$. Alle $26$ hat man schnell ausprobiert.',
    en: 'A key is a shift from $0$ to $25$. A shift by $26$ would be the same as one by $0$. Trying all $26$ takes no time.' },
  'mono.keys': {
    de: 'Für $A$ gibt es $26$ Möglichkeiten, für $B$ noch $25$, dann $24$ und so weiter. Zusammen sind das $26 · 25 · 24 · … · 1 = 26!$, etwa $4 · 10^{26}$ Schlüssel.',
    en: 'There are $26$ choices for $A$, then $25$ for $B$, then $24$, and so on. Together that makes $26 · 25 · 24 · … · 1 = 26!$, about $4 · 10^{26}$ keys.' },
  'mono.frequency': {
    de: 'Weil jeder Buchstabe immer durch denselben ersetzt wird, bleibt seine Häufigkeit erhalten. Der häufigste Buchstabe im Chiffrat steht wahrscheinlich für $E$, die nächsten für andere häufige Buchstaben. So errät man die Zuordnung, ohne Schlüssel durchzuprobieren.',
    en: 'Because every letter is always replaced by the same one, its frequency is preserved. The most common letter in the ciphertext probably stands for $E$, the next ones for other common letters. That reveals the mapping without trying keys.' },
};
