// single characters of a String, NAN, and casts inside casts
#include <math.h>
String word1 = "abc", list[2] = {"one", "two"};
float broken() { return NAN; }
void first(String &s, char c) { s[0] = c; }
int percent(int a, int b) { return (int)((float)a / b * 100); }
void ten(int *p) { *p = 10; }
void setup() {
  Serial.begin(9600);
  word1[1] = 'X'; Serial.println(word1);
  word1[0] = word1[2]; Serial.println(word1);
  list[1][0] = 'T'; Serial.println(list[1]);
  first(word1, 'Q'); Serial.println(word1);
  for (unsigned int i = 0; i < word1.length(); i++) word1[i] += 1;
  Serial.println(word1);
  word1[0]--; ++word1[1]; Serial.println(word1);
  word1[9] = 'z'; Serial.println(word1.length());
  float t = broken(); if (isnan(t)) Serial.println("no reading");
  Serial.println(t); Serial.println(INFINITY);
  Serial.println(percent(1, 3)); Serial.println((byte)((int)(3.7 * 2) + (byte)255));
  Serial.println(uint8_t(300)); Serial.println(lround(2.5)); Serial.println(NUM_ANALOG_INPUTS);
  int a, *p = &a, b = 3; ten(&a); *p += b; Serial.println(a);
  Serial.println("#END");
}
void loop() {}
