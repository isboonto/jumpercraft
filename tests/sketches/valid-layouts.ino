// Correct code in many layouts: none of it may be refused
#define TIMES(n) for (int k = 0; k < n; k++)
#define GREETING "good" " day"
enum { FIRST = 1, SECOND };
typedef unsigned long ulong_t;
unsigned bare = 5;
long long big = 5000000000LL;
unsigned long int uli = 7;
int one, two = 3, three;
const int table[] = {1, 2,
  3, 4};
const float parts[] = {.5, 5., 1e-3, 1.5e3f, 2.5F};
int later = 0x1F;
volatile int hits = 0;
static const char* const mode = "slow";
int add(int a, int b = 3);
int add(int a, int b) { return a + b; }
void unnamed(int, float) { hits++; }
int sum(const int v[], int n)
{
  int s = 0;
  for (int i = 0; i < n; i++)
    s += v[i];
  return s;
}
const char *say(int n) { return n ? "yes" : "no"; }
int words = 4;
int number2 = 2, e5 = 1, x1f = 3;

void setup() {
  Serial.begin(9600);
  Serial.println(GREETING);
  Serial.println(F("flash"));
  Serial.println("a" "b"
                 "c");
  TIMES(3) hits++;
  auto twice = [](int v) { return v * 2; };
  Serial.println(twice(4));
  int i = 0;
  for (int i = 5; i < 7; i++) { hits += i; }
  Serial.println(i);
  for (;;) { if (++i > 3) break; }
  while (i < 10) i++;
  do { i--; } while (i > 5);
  if (i == 5) { Serial.println("five"); } else if (i) { Serial.println("other"); }
  if ((i = 2) > 1) {
    i++;
  }
  if (add(1) == 4 && (hits > 0)) {
    Serial.println(hits);
  }
  if (sum(table, sizeof(table) / sizeof(table[0])) == 10) Serial.println("ten");
  switch (i) {
    case FIRST: Serial.println("first"); break;
    case 3: { int i = 9; Serial.println(i); } break;
    default: Serial.println("?");
  }
  unnamed(1, 2.0);
  float f = (float) 3 / 2;
  Serial.println(f);
  Serial.println((int) 2.9);
  Serial.println(parts[1] + parts[4]);
  Serial.println(1000UL * 60);
  Serial.println(B101 + 0b11 + later);
  Serial.println(mode);
  Serial.println(say(0));
  Serial.println(words + number2 + e5 + x1f);
  Serial.println((unsigned long)big);
  ulong_t t = 5, u = 6;
  Serial.println(t * u + uli + bare + one + two + three);
  char c = 'x', d = '"', q = '\'';
  Serial.print(c); Serial.print(d); Serial.println(q);
  int a = 5; int b = 6;
  if (a < b) a = 7; else b = 8;
  Serial.println(a + b);
  int *p = &a;
  (void) p;
  Serial.println
    ("next line");
  String s = "x=" + String(a) +
             ", y=" + b;
  Serial.println(s);
  // it's an apostrophe in a comment
  Serial.println("/* no comment */ // none");
  Serial.println("#END");
}
void loop() {}
