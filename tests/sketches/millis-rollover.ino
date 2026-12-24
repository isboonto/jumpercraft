// the usual "has enough time passed" test keeps working when millis() starts again from 0
void setup() {
  Serial.begin(9600);
  unsigned long before = 4294967290UL, now = 20;
  Serial.println(now - before);
  if (now - before >= 25) Serial.println("time is up"); else Serial.println("still waiting");
  unsigned long t = millis(); delay(250); unsigned long d = millis() - t;
  Serial.println(d >= 249 && d <= 252);
  t = millis(); while (millis() - t < 100) {} d = millis() - t;
  Serial.println(d >= 99 && d <= 102);
  Serial.println("#END");
}
void loop() {}
