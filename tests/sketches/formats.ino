// sprintf and print with a format, in the same way as the board
char b[40];
void show() { Serial.print('['); Serial.print(b); Serial.println(']'); }
void setup() {
  Serial.begin(9600);
  sprintf(b, "%5.2s", "hello"); show();
  sprintf(b, "%-5s|%5s", "ab", "cd"); show();
  sprintf(b, "%o %#o", 8, 8); show();
  sprintf(b, "%x %X %#x %04x", 255, 255, 255, 10); show();
  sprintf(b, "%u", -1); show();
  sprintf(b, "%d", (int)40000); show();
  sprintf(b, "%x", -1); show();
  sprintf(b, "%ld %lu %lx", -5L, 3000000000UL, 65536L); show();
  sprintf(b, "%+d % d %+d", 5, 5, -5); show();
  sprintf(b, "%05d %-5d| %5d %.3d", -42, 42, 42, 7); show();
  sprintf(b, "%c%c %d", 'a', 66, 'A'); show();
  sprintf(b, "%5.1f %d", 1.5, 3); show();
  sprintf(b, "%02d:%02d 100%%", 7, 5); show();

  Serial.println('A', HEX);
  Serial.println(100, 3);
  Serial.println(5, 2);
  Serial.println(-7, HEX);
  Serial.println(-7, DEC);
  Serial.println(String(-7, HEX));
  Serial.println(String(200, BIN));
  Serial.println(String(-7L, HEX));
  int n = Serial.println(1234);
  Serial.println(n);
  Serial.println(Serial.print("abc"));

  Serial.println(2.675, 2);
  Serial.println(0.005);
  Serial.println(1.005);
  Serial.println(-1.0 / 0.0);
  Serial.println(16777217.0);
  float f = 0.1;
  Serial.println(f * 3, 8);
  Serial.println(3.14159, 4);
  Serial.println(-2.5, 0);
  Serial.println(99.999);
  Serial.println(1e10);
  Serial.println("#END");
}
void loop() {}
