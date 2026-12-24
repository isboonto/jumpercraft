// wires: D9-D2
// digitalRead and pulseIn see the pulses of analogWrite (490 Hz on pin 9)
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT); analogWrite(9, 64); delay(50);
  int high = 0; for (int i = 0; i < 1000; i++) { high += digitalRead(2); delayMicroseconds(97); }
  Serial.println(high > 200 && high < 300);
  unsigned long on = pulseIn(2, HIGH), off = pulseIn(2, LOW);
  Serial.println(on > 480 && on < 540); Serial.println(off > 1480 && off < 1580);
  Serial.println("#END");
}
void loop() {}
