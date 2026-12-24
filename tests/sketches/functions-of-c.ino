// Functions from the C library and Arduino.h that sketches use now and then
// input: 12,skip>75;end
void setup() {
  Serial.begin(9600);
  float f = 0, bad = sqrt(-1.0);
  Serial.println(isnan(f));
  Serial.println(isnan(bad));
  if (isnan(bad)) Serial.println("no sensor");
  Serial.println(isinf(f));
  Serial.println(cbrt(27.0));
  Serial.println(hypot(3, 4));
  int a = 0, b = 0;
  Serial.println(sscanf("12 -7", "%d %d", &a, &b));
  Serial.println(a + b);
  char name[8];
  int v[2];
  Serial.println(sscanf("led=40", "%3s=%d", name, &v[1]));
  Serial.println(name);
  Serial.println(v[1]);
  Serial.println(sscanf("ff:x", "%x:%d", &a, &b));
  Serial.println(a);
  Serial.println(strtol("ff", NULL, 16));
  Serial.println(strtol("-42abc", NULL, 10));
  Serial.println(strtoul("0x1F", NULL, 0));
  Serial.println(strtod("2.50V", NULL));
  Serial.println(memcmp("ab", "ab", 2));
  byte p[] = {1, 2, 3}, q[] = {1, 2, 4};
  Serial.println(memcmp(p, q, 2) == 0);
  Serial.println(memcmp(p, q, 3) < 0);
  char t[20];
  ultoa(3000000000UL, t, 10);
  Serial.println(t);
  sprintf_P(t, PSTR("%d%%"), 50);
  Serial.println(t);
  int n = 1;
  bitToggle(n, 1);
  Serial.println(n);
  bitToggle(n, 0);
  Serial.println(n);
  Serial.println(_BV(3) | _BV(0));
  Serial.println(makeWord(1, 2));
  byte y[4];
  String("abcdef").getBytes(y, 4);
  Serial.println(y[1]);
  Serial.println(y[3]);
  int w = 0;
  bitWrite(w, 15, 1);
  Serial.println(w);
  byte r = 0xFF;
  bitClear(r, 0);
  Serial.println(r);

  while (Serial.available() < 15) {}
  Serial.println(Serial.parseInt());
  Serial.println(Serial.find(">")); // (the real compiler warns)
  Serial.println(Serial.parseInt());
  Serial.println((int)Serial.readBytesUntil(';', t, 10));
  int k = Serial.readBytesUntil('d', t, 10);
  t[k] = 0;
  Serial.println(t);
  Serial.println("#END");
}
void loop() {}
