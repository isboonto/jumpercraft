// Tables and texts in the flash memory, and sketches that use them
const char red[] PROGMEM = "red";
const char green[] PROGMEM = "green";
const char* const colors[] PROGMEM = {red, green};
const byte wave[] PROGMEM = {10, 200, 30};
const int steps[] PROGMEM = {-5, 300};
const float gains[] PROGMEM = {0.5, 2.0};
char buffer[12];
void setup() {
  Serial.begin(9600);
  for (byte i = 0; i < 2; i++) {
    strcpy_P(buffer, (char *)pgm_read_word(&(colors[i])));
    Serial.println(buffer);
  }
  for (int i = 0; i < 3; i++) Serial.println(pgm_read_byte(&wave[i]) + 1);
  Serial.println(pgm_read_byte(wave + 1));
  Serial.println((int)pgm_read_word(&steps[0]));
  Serial.println(pgm_read_float(&gains[1]));
  Serial.println(strlen_P(green));
  Serial.println(*(gains + 1));
  Serial.println("#END");
}
void loop() {}
