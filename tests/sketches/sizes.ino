// sizeof counts bytes; the number of elements needs a division
void setup() {
  Serial.begin(9600);
  int q[5]; byte b[5]; long l[3]; float f; char t[] = "hello";
  Serial.println(sizeof(q)); Serial.println(sizeof(q) / sizeof(q[0])); Serial.println(sizeof(b));
  Serial.println(sizeof(l)); Serial.println(sizeof(f)); Serial.println(sizeof(t));
  Serial.println(sizeof(int)); Serial.println(sizeof(long)); Serial.println(sizeof(double)); Serial.println(sizeof(char));
  for (unsigned int i = 0; i < sizeof(q) / sizeof(q[0]); i++) q[i] = i * i;
  Serial.println(q[4]);
  Serial.println("#END");
}
void loop() {}
