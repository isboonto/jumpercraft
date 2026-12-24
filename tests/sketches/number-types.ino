// byte, int and unsigned arithmetic, in variables, arrays, parameters and return values
enum class M { OFF, ON };
int half(int x) { return x / 2.0; }
byte low(int x) { return x; }
void show(byte x) { Serial.println(x); }
void setup() {
  Serial.begin(9600);
  byte a[2]; a[0] = 300; a[1] = 255; a[1]++;  // (the real compiler warns)
  Serial.println(a[0]); Serial.println(a[1]);
  int q[3] = { 1, 2, 3 }; q[0] = 7 / 2.0; Serial.println(q[0]);
  unsigned long x = 5, y = 10; Serial.println(x - y);
  unsigned int c = 1; int d = -1; Serial.println(c > d ? "greater" : "not greater");
  Serial.println(half(5)); Serial.println(low(300)); show(257);  // (the real compiler warns)
  int k = 32767; k++; Serial.println(k);
  long big = 300 * 200;  // warning
  Serial.println(big);
  long right = 300L * 200; Serial.println(right);
  bool b = 5; Serial.println(b);
  char ch = 'A'; Serial.println(ch); Serial.println(ch + 1); ch++; Serial.println(ch);
  Serial.println(-7 / 2); Serial.println(-7 % 3); Serial.println(7 / 2 * 2.0); Serial.println(1 + int(2.9)); Serial.println(int(2.9) * 1.0);
  Serial.println(5 / 2); Serial.println(5 / 2.0); Serial.println((int)3.9); Serial.println((int)-3.9);
  byte l = 0; for (byte i = 0; i < 8; i++) if (i % 2) bitSet(l, i);
  Serial.println(l, BIN); Serial.println(~l); Serial.println((byte)~l);
  int s = 1 << 14; s <<= 1; Serial.println(s);
  unsigned int u = 0; u--; Serial.println(u);
  float f = 1.0 / 3; Serial.println(f, 4); int fi = f * 10; Serial.println(fi);
  Serial.println((int)M::ON);
  uint8_t w = 200; w += 100; Serial.println(w); int8_t sb = 127; sb++; Serial.println(sb);
  Serial.println("#END");
}
void loop() {}
