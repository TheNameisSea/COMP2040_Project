# Checkpoint 2 decisions

**Q-10. Clock reference bits.** Installing a page or hitting it sets its
reference bit. Only a Clock scan clears the bit. The hand starts at frame
0, stays in place while free frames fill, and resumes just past the last
victim. Free and loading frames are skipped. LRU breaks equal timestamps
by taking the lowest eligible frame index.
