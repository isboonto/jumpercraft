// input: on 25
// serialEvent() is called when text has arrived
String word1; int number = 0; bool got = false;
void setup() { Serial.begin(9600); }
void loop() { if (got) { Serial.println(word1); Serial.println(number + 1); Serial.println("#END"); got = false; } }
void serialEvent() { word1 = Serial.readStringUntil(' '); number = Serial.parseInt(); got = true; }
