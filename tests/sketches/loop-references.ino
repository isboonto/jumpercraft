// for (int &x : list): the loop changes the elements themselves
int a[] = {1, 2, 3}; byte b[2] = {200, 100}; String names[] = {" one ", "two"}; float f[2] = {1.5, 2};
int grid[2][2] = {{1, 2}, {3, 4}}; char text[] = "abc";
void setup() {
  Serial.begin(9600);
  for (int &x : a) x *= 2;
  for (int x : a) { x = 0; }
  for (auto &x : a) { if (x > 2) x++; else x = 9; Serial.print(x); Serial.print(' '); }
  Serial.println(a[0] + a[1] + a[2]);
  for (byte &v : b) v += 100;
  Serial.println(b[0]); Serial.println(b[1]);
  for (String &s : names) { s.trim(); s += "!"; }
  Serial.println(names[0] + names[1]);
  for (float &v : f) v /= 2;
  Serial.println(f[0] + f[1], 3);
  for (auto &row : grid) for (int &v : row) v = v * v;
  Serial.println(grid[0][1] + grid[1][1]);
  for (char &c : text) if (c) c -= 32;
  Serial.println(text);
  for (const int &x : a) Serial.print(x);
  Serial.println();
  Serial.println("#END");
}
void loop() {}
