// wires: D7-D2, D8-D3
// digitalWrite(HIGH) before pinMode(OUTPUT): the pin starts HIGH (usual with relay boards)
void setup() {
  Serial.begin(9600);
  digitalWrite(7, HIGH); pinMode(7, OUTPUT); pinMode(8, OUTPUT); delay(5);
  Serial.println(digitalRead(2)); Serial.println(digitalRead(3));
  digitalWrite(7, LOW); digitalWrite(8, HIGH); delay(5);
  Serial.println(digitalRead(2)); Serial.println(digitalRead(3));
  pinMode(4, INPUT_PULLUP); delay(5); Serial.println(digitalRead(4));
  Serial.println("#END");
}
void loop() {}
