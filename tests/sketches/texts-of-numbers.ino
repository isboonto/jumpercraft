// A number that becomes (part of) a String is rounded in another way than a printed one
void setup() {
  Serial.begin(9600);
  float t = 21.456, h = 2.675;
  Serial.println(String(t));
  Serial.println(String(t, 1));
  Serial.println("T=" + String(h) + " C");
  Serial.println(String(1.005, 3));
  Serial.println(String(-0.5, 0));
  Serial.println(String(12.0));
  String s = "x";
  s += 0.125;
  s += 7;
  Serial.println(s);
  Serial.println(String(1.0 / 3, 6));
  Serial.println(t, 5);
  Serial.println(t * 100, 1);
  Serial.println(1.0 / 3, 7);
  Serial.println("#END");
}
void loop() {}
