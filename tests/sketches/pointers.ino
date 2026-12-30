// pointers to numbers, into arrays and in texts
const byte ROWS = 2, COLS = 3; byte matrix[ROWS][COLS]; const byte SEG[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F}; int melody[][2] = {{262, 4}, {294, 8}, {0, 2}};
void digits(int n, byte d[4]) { for (int i = 3; i >= 0; i--) { d[i] = n % 10; n /= 10; } }
void rot(int *a, int n, int k) { while (k-- > 0) { int t = a[n - 1]; for (int i = n - 1; i > 0; i--) a[i] = a[i - 1]; a[0] = t; } }
void minmax(int *b, int *e, int &lo, int &hi) { lo = hi = *b; while (++b < e) { if (*b < lo) lo = *b; else if (*b > hi) hi = *b; } }
void put(char *dst, const char *src) { while ((*dst++ = *src++)) ; }
int slen(const char *s) { const char *p = s; while (*p) p++; return p - s; }
void rev(char *s) { char *e = s + strlen(s) - 1; while (s < e) { char t = *s; *s++ = *e; *e-- = t; } }
bool split(int v, int *q, int *r, int by = 10) { if (!by) return false; *q = v / by; *r = v % by; return true; }
void setup() { Serial.begin(9600); byte d[4]; digits(5093, d); for (byte x : d) { Serial.print(SEG[x], HEX); Serial.print(' '); } Serial.println(); int a[] = {1, 2, 3, 4, 5}; rot(a, 5, 2); for (int i = 0; i < 5; i++) Serial.print(a[i]); Serial.println(); int lo, hi; minmax(a, a + 5, lo, hi); Serial.println(lo * 10 + hi); minmax(a + 1, a + 3, lo, hi); Serial.println(lo * 10 + hi); char b[12]; put(b, "stream"); Serial.println(b); Serial.println(slen(b)); rev(b); Serial.println(b); rev(b + 2); Serial.println(b); int q, r; if (split(57, &q, &r)) { Serial.print(q); Serial.print(' '); Serial.println(r); } split(57, &a[0], &a[1], 8); Serial.println(a[0] * 10 + a[1]);
 for (auto &m : melody) { Serial.print(m[0]); Serial.print('/'); Serial.print(m[1]); Serial.print(' '); } Serial.println(); matrix[1][2] = 7; byte *row = matrix[1]; Serial.println(row[2]); int *pa = a, *pb = &a[4]; Serial.println(pb - pa); Serial.println(*pb); Serial.println("#END"); }
void loop() {}
