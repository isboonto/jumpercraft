// wires: D7-D2
// every edge counts, also when the pulses come without a pause
volatile int n = 0;
void count() { n++; }
void setup() {
  Serial.begin(9600);
  pinMode(7, OUTPUT); pinMode(2, INPUT);
  attachInterrupt(digitalPinToInterrupt(2), count, RISING);
  for (int i = 0; i < 10; i++) { digitalWrite(7, HIGH); digitalWrite(7, LOW); }
  delay(5); Serial.println(n);
  for (int i = 0; i < 10; i++) { digitalWrite(7, HIGH); delay(2); digitalWrite(7, LOW); delay(2); }
  Serial.println(n);
  noInterrupts(); digitalWrite(7, HIGH); digitalWrite(7, LOW); int held = n; interrupts();
  delay(5); Serial.println(held); Serial.println(n);
  detachInterrupt(digitalPinToInterrupt(2)); digitalWrite(7, HIGH); delay(5); Serial.println(n);
  Serial.println("#END");
}
void loop() {}
