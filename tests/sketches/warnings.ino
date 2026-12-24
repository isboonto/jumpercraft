// the real compiler only warns about these on the UNO, Nano and Mega: the sketch still runs
void nothing() { return 5; }                    // warning
int number() { return "x"; }                    // warning
char c = "A";                                   // warning
bool d = "x";
void setup() {
  Serial.begin(9600);
  byte e = "2";                                 // warning
  e = "4";                                      // warning
  int s[2]; s[0] = "q";                         // warning
  digitalWrite("13", HIGH);                     // warning
  int long1 = 'ab';                             // warning
  long product = 60 * 1000;                     // warning
  nothing(); Serial.println(d); Serial.println(number() != 0); Serial.println(long1); Serial.println(product);
  Serial.println("#END");
}
void loop() {}
