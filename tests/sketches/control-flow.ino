// switch, loops, break, continue, two-dimensional arrays, enum
enum State { IDLE, RUN = 5, DONE };
int grid[2][3] = { { 1, 2, 3 }, { 4, 5, 6 } };
void setup() {
  Serial.begin(9600);
  for (int i = 0; i < 5; i++) {
    if (i == 1) continue;
    if (i == 4) break;
    switch (i) { case 0: Serial.print("zero "); case 2: Serial.print("two "); break; default: Serial.print("other "); }
  }
  Serial.println();
  int n = 3; while (n--) Serial.print(n); Serial.println(n);
  do { n++; } while (n < 3); Serial.println(n);
  int sum = 0; for (int r = 0; r < 2; r++) for (int c = 0; c < 3; c++) sum += grid[r][c]; Serial.println(sum);
  State s = RUN; Serial.println(s); s = DONE; Serial.println(s); Serial.println(s == IDLE ? "idle" : "busy");
  int i = 5; Serial.println(i++ + ++i); Serial.println(i > 3 && i < 10 || i == 0); Serial.println(!i);
  Serial.println(5 & 3); Serial.println(5 | 3); Serial.println(5 ^ 3); Serial.println(20 >> 2);
  Serial.println("#END");
}
void loop() {}
